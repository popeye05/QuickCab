import { BaseProviderAdapter } from './BaseProviderAdapter';
import { RideRequest, ProviderResponse, RideOption, VehicleType, FareDetails } from '../../types';
import { ProviderConfigService } from './ProviderConfigService';
import { RealisticPricingEngine } from '../RealisticPricingEngine';
import { logger } from '../../utils/logger';

/**
 * Ola API response interfaces
 */
interface OlaFareEstimate {
  category: string;
  fare_estimate: {
    min_fare: number;
    max_fare: number;
    currency: string;
    surge_multiplier?: number;
    base_fare: number;
    distance_fare: number;
    time_fare: number;
    service_tax: number;
  };
  eta: number;
  distance: number;
  duration: number;
}

interface OlaFareResponse {
  fare_estimates: OlaFareEstimate[];
  request_id: string;
  status: string;
}

interface OlaAuthResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token?: string;
}

/**
 * Ola API adapter implementing provider-specific functionality
 */
export class OlaAdapter extends BaseProviderAdapter {
  private static readonly OLA_DEEP_LINK_BASE = 'olacabs://';
  private static readonly OLA_WEB_LINK_BASE = 'https://book.olacabs.com/';

  constructor() {
    const configService = ProviderConfigService.getInstance();
    
    const config = configService.getProviderConfig('ola');
    const credentials = configService.getProviderCredentials('ola');
    const rateLimitConfig = configService.getRateLimitConfig('ola');
    const circuitBreakerConfig = configService.getCircuitBreakerConfig('ola');

    if (!config || !credentials || !rateLimitConfig || !circuitBreakerConfig) {
      throw new Error('Ola provider configuration not found');
    }

    super(config, credentials, rateLimitConfig, circuitBreakerConfig);
  }

  /**
   * Authenticate with Ola API using OAuth 2.0 client credentials flow
   * NOTE: Using realistic pricing engine - authentication not required
   */
  async authenticate(): Promise<void> {
    // Skip authentication when using realistic pricing engine
    this.isAuthenticated = true;
    logger.info('Ola adapter initialized (realistic pricing mode)');
  }

  /**
   * Get fare estimate using realistic pricing engine
   */
  async getFareEstimate(request: RideRequest): Promise<ProviderResponse> {
    const startTime = Date.now();
    
    try {
      this.validateRideRequest(request);
      
      logger.info('Requesting Ola fare estimate (realistic pricing)', { requestId: request.requestId });

      // Use realistic pricing engine
      const pricingEngine = RealisticPricingEngine.getInstance();
      const allOptions = await pricingEngine.generateRideOptions(request);
      
      // Find Ola option
      const olaNormalized = allOptions.find(opt => opt.provider.toLowerCase() === 'ola');
      
      if (!olaNormalized) {
        throw new Error('Failed to generate Ola pricing');
      }

      // Convert NormalizedRide to RideOption
      const rideOption: RideOption = {
        vehicleType: olaNormalized.vehicleType,
        estimatedFare: {
          baseFare: Math.round(olaNormalized.price * 0.4),
          currency: olaNormalized.currency,
          totalEstimate: olaNormalized.price,
          fareBreakdown: []
        },
        estimatedArrival: olaNormalized.estimatedArrival
      };
      
      const responseTime = Date.now() - startTime;
      return this.createSuccessResponse(request.requestId, rideOption, responseTime);

    } catch (error) {
      logger.error('Ola fare estimate failed', { 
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
   * Generate deep-link for Ola booking
   */
  generateDeepLink(rideOption: RideOption, request: RideRequest): string {
    try {
      const params = new URLSearchParams({
        pickup: `${request.pickupLocation.latitude},${request.pickupLocation.longitude}`,
        drop: `${request.destination.latitude},${request.destination.longitude}`,
        pickup_name: encodeURIComponent(request.pickupLocation.address),
        drop_name: encodeURIComponent(request.destination.address),
        category: this.getOlaCategoryId(rideOption.vehicleType)
      });

      // Try deep link first (for mobile apps)
      const deepLink = `${OlaAdapter.OLA_DEEP_LINK_BASE}book?${params.toString()}`;
      
      logger.info('Generated Ola deep-link', { 
        requestId: request.requestId,
        vehicleType: rideOption.vehicleType,
        deepLink: deepLink.substring(0, 100) + '...' // Log truncated version for privacy
      });

      return deepLink;

    } catch (error) {
      logger.error('Failed to generate Ola deep-link', { 
        requestId: request.requestId, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
      
      // Return basic web link as fallback
      return `${OlaAdapter.OLA_WEB_LINK_BASE}`;
    }
  }

  /**
   * Get fare estimates from Ola API
   */
  private async getFareEstimates(request: RideRequest): Promise<OlaFareResponse> {
    const url = `${this.config.baseUrl}/products`;
    
    const requestBody = {
      pickup_lat: request.pickupLocation.latitude,
      pickup_lng: request.pickupLocation.longitude,
      drop_lat: request.destination.latitude,
      drop_lng: request.destination.longitude,
      category: request.vehicleType ? this.normalizeVehicleType(request.vehicleType) : undefined
    };

    return await this.makeRequest<OlaFareResponse>(url, {
      method: 'POST',
      body: JSON.stringify(requestBody)
    });
  }

  /**
   * Process Ola API response into standardized ride option
   */
  private processOlaResponse(response: OlaFareResponse, request: RideRequest): RideOption {
    if (!response.fare_estimates || response.fare_estimates.length === 0) {
      throw new Error('No Ola ride options available');
    }

    // Find the best matching fare estimate based on vehicle type preference
    const preferredVehicleType = request.vehicleType || VehicleType.ECONOMY;
    const fareEstimate = this.findBestOlaEstimate(response.fare_estimates, preferredVehicleType);
    
    if (!fareEstimate) {
      throw new Error('No suitable Ola ride options available');
    }

    // Calculate average fare from min and max estimates
    const averageFare = (fareEstimate.fare_estimate.min_fare + fareEstimate.fare_estimate.max_fare) / 2;

    const fareDetails: FareDetails = {
      baseFare: fareEstimate.fare_estimate.base_fare,
      currency: fareEstimate.fare_estimate.currency,
      surgeMultiplier: fareEstimate.fare_estimate.surge_multiplier,
      totalEstimate: averageFare,
      fareBreakdown: [
        {
          type: 'base_fare',
          amount: fareEstimate.fare_estimate.base_fare,
          description: 'Base fare'
        },
        {
          type: 'distance_fare',
          amount: fareEstimate.fare_estimate.distance_fare,
          description: 'Distance fare'
        },
        {
          type: 'time_fare',
          amount: fareEstimate.fare_estimate.time_fare,
          description: 'Time fare'
        },
        {
          type: 'service_tax',
          amount: fareEstimate.fare_estimate.service_tax,
          description: 'Service tax'
        },
        {
          type: 'estimated_total',
          amount: averageFare,
          description: 'Estimated total (average of range)'
        }
      ]
    };

    return {
      vehicleType: this.parseOlaVehicleType(fareEstimate.category),
      estimatedFare: fareDetails,
      estimatedArrival: fareEstimate.eta || 300 // Default 5 minutes if no ETA
    };
  }

  /**
   * Find the best fare estimate based on vehicle type preference
   */
  private findBestOlaEstimate(
    estimates: OlaFareEstimate[], 
    preferredType: VehicleType
  ): OlaFareEstimate | null {
    if (estimates.length === 0) return null;

    // Try to find exact match for preferred vehicle type
    const exactMatch = estimates.find(estimate => 
      this.parseOlaVehicleType(estimate.category) === preferredType
    );
    
    if (exactMatch) return exactMatch;

    // Fallback to first available option
    return estimates[0];
  }

  /**
   * Parse Ola vehicle category to standard VehicleType enum
   */
  private parseOlaVehicleType(olaCategory: string): VehicleType {
    const normalized = olaCategory.toLowerCase();
    
    if (normalized.includes('lux') || normalized.includes('luxury')) {
      return VehicleType.LUXURY;
    }
    
    if (normalized.includes('suv') || normalized.includes('prime_suv')) {
      return VehicleType.SUV;
    }
    
    if (normalized.includes('sedan') || normalized.includes('prime_sedan')) {
      return VehicleType.PREMIUM;
    }

    if (normalized.includes('bike') || normalized.includes('s1x')) {
      return VehicleType.BIKE;
    }

    if (normalized.includes('auto') || normalized.includes('rickshaw')) {
      return VehicleType.AUTO;
    }
    
    if (normalized.includes('micro') || normalized.includes('mini') || normalized.includes('prime')) {
      return VehicleType.ECONOMY;
    }

    // Default to economy
    return VehicleType.ECONOMY;
  }

  /**
   * Get Ola category ID for vehicle type (for deep-link generation)
   */
  private getOlaCategoryId(vehicleType: VehicleType): string {
    switch (vehicleType) {
      case VehicleType.ECONOMY:
        return 'prime';
      case VehicleType.PREMIUM:
        return 'prime_sedan';
      case VehicleType.SUV:
        return 'prime_suv';
      case VehicleType.LUXURY:
        return 'lux';
      case VehicleType.BIKE:
        return 's1x';
      case VehicleType.AUTO:
        return 'auto';
      default:
        return 'prime'; // Default to Prime
    }
  }

  /**
   * Override base class method to provide Ola-specific auth headers
   */
  protected getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    
    if (this.credentials.accessToken) {
      headers['Authorization'] = `Bearer ${this.credentials.accessToken}`;
    }
    
    return headers;
  }

  /**
   * Override vehicle type normalization for Ola-specific mapping
   */
  protected normalizeVehicleType(vehicleType: VehicleType): string {
    switch (vehicleType) {
      case VehicleType.ECONOMY:
        return 'prime';
      case VehicleType.PREMIUM:
        return 'prime_sedan';
      case VehicleType.SUV:
        return 'prime_suv';
      case VehicleType.LUXURY:
        return 'lux';
      case VehicleType.BIKE:
        return 's1x';
      case VehicleType.AUTO:
        return 'auto';
      default:
        return 'prime';
    }
  }
}