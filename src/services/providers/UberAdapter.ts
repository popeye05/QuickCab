import { BaseProviderAdapter } from './BaseProviderAdapter';
import { ProviderAdapter, ProviderCredentials, RateLimitConfig, CircuitBreakerConfig } from './ProviderAdapter';
import { RideRequest, ProviderResponse, RideOption, ProviderConfig, VehicleType, FareDetails } from '../../types';
import { ProviderConfigService } from './ProviderConfigService';
import { RealisticPricingEngine } from '../RealisticPricingEngine';
import { logger } from '../../utils/logger';

/**
 * Uber API response interfaces
 */
interface UberPriceEstimate {
  localized_display_name: string;
  distance: number;
  display_name: string;
  product_id: string;
  high_estimate: number;
  low_estimate: number;
  duration: number;
  estimate: string;
  currency_code: string;
  surge_multiplier?: number;
}

interface UberPriceResponse {
  prices: UberPriceEstimate[];
}

interface UberTimeEstimate {
  localized_display_name: string;
  estimate: number;
  display_name: string;
  product_id: string;
}

interface UberTimeResponse {
  times: UberTimeEstimate[];
}

interface UberAuthResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
}

/**
 * Uber API adapter implementing provider-specific functionality
 */
export class UberAdapter extends BaseProviderAdapter {
  private static readonly UBER_DEEP_LINK_BASE = 'uber://';
  private static readonly UBER_WEB_LINK_BASE = 'https://m.uber.com/ul/';

  constructor() {
    const configService = ProviderConfigService.getInstance();
    
    const config = configService.getProviderConfig('uber');
    const credentials = configService.getProviderCredentials('uber');
    const rateLimitConfig = configService.getRateLimitConfig('uber');
    const circuitBreakerConfig = configService.getCircuitBreakerConfig('uber');

    if (!config || !credentials || !rateLimitConfig || !circuitBreakerConfig) {
      throw new Error('Uber provider configuration not found');
    }

    super(config, credentials, rateLimitConfig, circuitBreakerConfig);
  }

  /**
   * Authenticate with Uber API using OAuth 2.0 client credentials flow
   * NOTE: Using realistic pricing engine - authentication not required
   */
  async authenticate(): Promise<void> {
    // Skip authentication when using realistic pricing engine
    this.isAuthenticated = true;
    logger.info('Uber adapter initialized (realistic pricing mode)');
  }

  /**
   * Get fare estimate using realistic pricing engine
   */
  async getFareEstimate(request: RideRequest): Promise<ProviderResponse> {
    const startTime = Date.now();
    
    try {
      this.validateRideRequest(request);
      
      logger.info('Requesting Uber fare estimate (realistic pricing)', { requestId: request.requestId });

      // Use realistic pricing engine
      const pricingEngine = RealisticPricingEngine.getInstance();
      const allOptions = await pricingEngine.generateRideOptions(request);
      
      // Find Uber option
      const uberNormalized = allOptions.find(opt => opt.provider.toLowerCase() === 'uber');
      
      if (!uberNormalized) {
        throw new Error('Failed to generate Uber pricing');
      }

      // Convert NormalizedRide to RideOption
      const rideOption: RideOption = {
        vehicleType: uberNormalized.vehicleType,
        estimatedFare: {
          baseFare: Math.round(uberNormalized.price * 0.4),
          currency: uberNormalized.currency,
          totalEstimate: uberNormalized.price,
          fareBreakdown: []
        },
        estimatedArrival: uberNormalized.estimatedArrival
      };
      
      const responseTime = Date.now() - startTime;
      return this.createSuccessResponse(request.requestId, rideOption, responseTime);

    } catch (error) {
      logger.error('Uber fare estimate failed', { 
        requestId: request.requestId, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
      
      return this.createErrorResponse(
        request.requestId, 
        error instanceof Error ? error : new Error('Unknown error occurred')
      );
    }
  }

  /**
   * Generate deep-link for Uber booking
   */
  generateDeepLink(rideOption: RideOption, request: RideRequest): string {
    try {
      const params = new URLSearchParams({
        action: 'setPickup',
        pickup_latitude: request.pickupLocation.latitude.toString(),
        pickup_longitude: request.pickupLocation.longitude.toString(),
        pickup_nickname: request.pickupLocation.address,
        dropoff_latitude: request.destination.latitude.toString(),
        dropoff_longitude: request.destination.longitude.toString(),
        dropoff_nickname: request.destination.address,
        product_id: this.getUberProductId(rideOption.vehicleType)
      });

      // Try deep link first (for mobile apps)
      const deepLink = `${UberAdapter.UBER_DEEP_LINK_BASE}?${params.toString()}`;
      
      // Fallback to web link
      const webLink = `${UberAdapter.UBER_WEB_LINK_BASE}?${params.toString()}`;

      logger.info('Generated Uber deep-link', { 
        requestId: request.requestId,
        vehicleType: rideOption.vehicleType,
        deepLink: deepLink.substring(0, 100) + '...' // Log truncated version for privacy
      });

      // Return deep link - client can handle fallback to web link
      return deepLink;

    } catch (error) {
      logger.error('Failed to generate Uber deep-link', { 
        requestId: request.requestId, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
      
      // Return basic web link as fallback
      return `${UberAdapter.UBER_WEB_LINK_BASE}`;
    }
  }

  /**
   * Get price estimates from Uber API
   */
  private async getPriceEstimates(request: RideRequest): Promise<UberPriceResponse> {
    const url = `${this.config.baseUrl}/estimates/price`;
    const params = new URLSearchParams({
      start_latitude: request.pickupLocation.latitude.toString(),
      start_longitude: request.pickupLocation.longitude.toString(),
      end_latitude: request.destination.latitude.toString(),
      end_longitude: request.destination.longitude.toString()
    });

    return await this.makeRequest<UberPriceResponse>(`${url}?${params.toString()}`);
  }

  /**
   * Get time estimates from Uber API
   */
  private async getTimeEstimates(request: RideRequest): Promise<UberTimeResponse> {
    const url = `${this.config.baseUrl}/estimates/time`;
    const params = new URLSearchParams({
      start_latitude: request.pickupLocation.latitude.toString(),
      start_longitude: request.pickupLocation.longitude.toString()
    });

    return await this.makeRequest<UberTimeResponse>(`${url}?${params.toString()}`);
  }

  /**
   * Combine price and time estimates into a single ride option
   */
  private combineEstimates(
    priceResponse: UberPriceResponse, 
    timeResponse: UberTimeResponse, 
    request: RideRequest
  ): RideOption {
    // Find the best matching price estimate based on vehicle type preference
    const preferredVehicleType = request.vehicleType || VehicleType.ECONOMY;
    const priceEstimate = this.findBestPriceEstimate(priceResponse.prices, preferredVehicleType);
    
    if (!priceEstimate) {
      throw new Error('No suitable Uber ride options available');
    }

    // Find corresponding time estimate
    const timeEstimate = timeResponse.times.find(
      time => time.product_id === priceEstimate.product_id
    );

    // Calculate average fare from high and low estimates
    const averageFare = (priceEstimate.high_estimate + priceEstimate.low_estimate) / 2;

    const fareDetails: FareDetails = {
      baseFare: priceEstimate.low_estimate,
      currency: priceEstimate.currency_code,
      surgeMultiplier: priceEstimate.surge_multiplier,
      totalEstimate: averageFare,
      fareBreakdown: [
        {
          type: 'base_fare',
          amount: priceEstimate.low_estimate,
          description: 'Base fare'
        },
        {
          type: 'estimated_total',
          amount: averageFare,
          description: 'Estimated total (average of range)'
        }
      ]
    };

    return {
      vehicleType: this.parseUberVehicleType(priceEstimate.display_name),
      estimatedFare: fareDetails,
      estimatedArrival: timeEstimate?.estimate || priceEstimate.duration || 300 // Default 5 minutes
    };
  }

  /**
   * Find the best price estimate based on vehicle type preference
   */
  private findBestPriceEstimate(
    prices: UberPriceEstimate[], 
    preferredType: VehicleType
  ): UberPriceEstimate | null {
    if (prices.length === 0) return null;

    // Try to find exact match for preferred vehicle type
    const exactMatch = prices.find(price => 
      this.parseUberVehicleType(price.display_name) === preferredType
    );
    
    if (exactMatch) return exactMatch;

    // Fallback to first available option
    return prices[0];
  }

  /**
   * Parse Uber vehicle type to standard VehicleType enum
   */
  private parseUberVehicleType(uberVehicleType: string): VehicleType {
    const normalized = uberVehicleType.toLowerCase();
    
    if (normalized.includes('pool') || normalized.includes('x') || normalized.includes('go')) {
      return VehicleType.ECONOMY;
    }
    
    if (normalized.includes('comfort') || normalized.includes('xl')) {
      return VehicleType.PREMIUM;
    }
    
    if (normalized.includes('suv') || normalized.includes('xl')) {
      return VehicleType.SUV;
    }
    
    if (normalized.includes('black') || normalized.includes('lux')) {
      return VehicleType.LUXURY;
    }

    // Default to economy
    return VehicleType.ECONOMY;
  }

  /**
   * Get Uber product ID for vehicle type (for deep-link generation)
   */
  private getUberProductId(vehicleType: VehicleType): string {
    // These are example product IDs - in real implementation, 
    // you'd get these from Uber's products API or configuration
    switch (vehicleType) {
      case VehicleType.ECONOMY:
        return 'a1111c8c-c720-46c3-8534-2fcdd730040d'; // UberX
      case VehicleType.PREMIUM:
        return '26546650-e557-4a7b-86e7-6a3942445247'; // Comfort
      case VehicleType.SUV:
        return '821415d8-3bd5-4e27-9604-194e4359a449'; // UberXL
      case VehicleType.LUXURY:
        return 'd4abaae7-f4d6-4152-91cc-77523e8165a4'; // Black
      default:
        return 'a1111c8c-c720-46c3-8534-2fcdd730040d'; // Default to UberX
    }
  }

  /**
   * Override base class method to provide Uber-specific auth headers
   */
  protected getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    
    if (this.credentials.accessToken) {
      headers['Authorization'] = `Bearer ${this.credentials.accessToken}`;
    }
    
    return headers;
  }

  /**
   * Override vehicle type normalization for Uber-specific mapping
   */
  protected normalizeVehicleType(vehicleType: VehicleType): string {
    switch (vehicleType) {
      case VehicleType.ECONOMY:
        return 'uberX';
      case VehicleType.PREMIUM:
        return 'uberCOMFORT';
      case VehicleType.SUV:
        return 'uberXL';
      case VehicleType.LUXURY:
        return 'uberBLACK';
      default:
        return 'uberX';
    }
  }
}