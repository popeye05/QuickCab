import { BaseProviderAdapter } from './BaseProviderAdapter';
import { RideRequest, ProviderResponse, RideOption, VehicleType, FareDetails } from '../../types';
import { ProviderConfigService } from './ProviderConfigService';
import { RealisticPricingEngine } from '../RealisticPricingEngine';
import { logger } from '../../utils/logger';

/**
 * Rapido API response interfaces
 */
interface RapidoFareEstimate {
  ride_type: string;
  fare: {
    base_fare: number;
    distance_fare: number;
    time_fare: number;
    total_fare: number;
    currency: string;
    surge_factor?: number;
  };
  eta_minutes: number;
  distance_km: number;
  duration_minutes: number;
  available: boolean;
}

interface RapidoFareResponse {
  success: boolean;
  data: {
    estimates: RapidoFareEstimate[];
    request_id: string;
  };
  message?: string;
}

interface RapidoAuthResponse {
  success: boolean;
  data: {
    access_token: string;
    expires_in: number;
  };
  message?: string;
}

/**
 * Rapido API adapter implementing provider-specific functionality for bike taxi services
 */
export class RapidoAdapter extends BaseProviderAdapter {
  private static readonly RAPIDO_DEEP_LINK_BASE = 'rapido://';
  private static readonly RAPIDO_WEB_LINK_BASE = 'https://rapido.bike/';

  constructor() {
    const configService = ProviderConfigService.getInstance();
    
    const config = configService.getProviderConfig('rapido');
    const credentials = configService.getProviderCredentials('rapido');
    const rateLimitConfig = configService.getRateLimitConfig('rapido');
    const circuitBreakerConfig = configService.getCircuitBreakerConfig('rapido');

    if (!config || !credentials || !rateLimitConfig || !circuitBreakerConfig) {
      throw new Error('Rapido provider configuration not found');
    }

    super(config, credentials, rateLimitConfig, circuitBreakerConfig);
  }

  /**
   * Authenticate with Rapido API using API key authentication
   * NOTE: Using realistic pricing engine - authentication not required
   */
  async authenticate(): Promise<void> {
    // Skip authentication when using realistic pricing engine
    this.isAuthenticated = true;
    logger.info('Rapido adapter initialized (realistic pricing mode)');
  }

  /**
   * Get fare estimate using realistic pricing engine
   */
  async getFareEstimate(request: RideRequest): Promise<ProviderResponse> {
    const startTime = Date.now();
    
    try {
      this.validateRideRequest(request);
      
      logger.info('Requesting Rapido fare estimate (realistic pricing)', { requestId: request.requestId });

      // Use realistic pricing engine
      const pricingEngine = RealisticPricingEngine.getInstance();
      const allOptions = await pricingEngine.generateRideOptions(request);
      
      // Find Rapido option
      const rapidoNormalized = allOptions.find(opt => opt.provider.toLowerCase() === 'rapido');
      
      if (!rapidoNormalized) {
        throw new Error('Failed to generate Rapido pricing');
      }

      // Convert NormalizedRide to RideOption
      const rideOption: RideOption = {
        vehicleType: rapidoNormalized.vehicleType,
        estimatedFare: {
          baseFare: Math.round(rapidoNormalized.price * 0.4),
          currency: rapidoNormalized.currency,
          totalEstimate: rapidoNormalized.price,
          fareBreakdown: []
        },
        estimatedArrival: rapidoNormalized.estimatedArrival
      };
      
      const responseTime = Date.now() - startTime;
      return this.createSuccessResponse(request.requestId, rideOption, responseTime);

    } catch (error) {
      logger.error('Rapido fare estimate failed', { 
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
   * Generate deep-link for Rapido booking
   */
  generateDeepLink(rideOption: RideOption, request: RideRequest): string {
    try {
      const params = new URLSearchParams({
        pickup_lat: request.pickupLocation.latitude.toString(),
        pickup_lng: request.pickupLocation.longitude.toString(),
        pickup_address: encodeURIComponent(request.pickupLocation.address),
        drop_lat: request.destination.latitude.toString(),
        drop_lng: request.destination.longitude.toString(),
        drop_address: encodeURIComponent(request.destination.address),
        ride_type: this.getRapidoRideType(rideOption.vehicleType)
      });

      // Try deep link first (for mobile apps)
      const deepLink = `${RapidoAdapter.RAPIDO_DEEP_LINK_BASE}book?${params.toString()}`;
      
      logger.info('Generated Rapido deep-link', { 
        requestId: request.requestId,
        vehicleType: rideOption.vehicleType,
        deepLink: deepLink.substring(0, 100) + '...' // Log truncated version for privacy
      });

      return deepLink;

    } catch (error) {
      logger.error('Failed to generate Rapido deep-link', { 
        requestId: request.requestId, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
      
      // Return basic web link as fallback
      return `${RapidoAdapter.RAPIDO_WEB_LINK_BASE}`;
    }
  }

  /**
   * Get fare estimates from Rapido API
   */
  private async getFareEstimates(request: RideRequest): Promise<RapidoFareResponse> {
    const url = `${this.config.baseUrl}/rides/estimate`;
    
    const requestBody = {
      pickup_location: {
        latitude: request.pickupLocation.latitude,
        longitude: request.pickupLocation.longitude,
        address: request.pickupLocation.address
      },
      drop_location: {
        latitude: request.destination.latitude,
        longitude: request.destination.longitude,
        address: request.destination.address
      },
      ride_type: request.vehicleType ? this.normalizeVehicleType(request.vehicleType) : 'bike'
    };

    return await this.makeRequest<RapidoFareResponse>(url, {
      method: 'POST',
      body: JSON.stringify(requestBody)
    });
  }

  /**
   * Process Rapido API response into standardized ride option
   */
  private processRapidoResponse(response: RapidoFareResponse, request: RideRequest): RideOption {
    if (!response.success || !response.data?.estimates || response.data.estimates.length === 0) {
      throw new Error('No Rapido ride options available');
    }

    // Find the best matching fare estimate based on vehicle type preference
    const preferredVehicleType = request.vehicleType || VehicleType.BIKE;
    const fareEstimate = this.findBestRapidoEstimate(response.data.estimates, preferredVehicleType);
    
    if (!fareEstimate || !fareEstimate.available) {
      throw new Error('No suitable Rapido ride options available');
    }

    const fareDetails: FareDetails = {
      baseFare: fareEstimate.fare.base_fare,
      currency: fareEstimate.fare.currency,
      surgeMultiplier: fareEstimate.fare.surge_factor,
      totalEstimate: fareEstimate.fare.total_fare,
      fareBreakdown: [
        {
          type: 'base_fare',
          amount: fareEstimate.fare.base_fare,
          description: 'Base fare'
        },
        {
          type: 'distance_fare',
          amount: fareEstimate.fare.distance_fare,
          description: 'Distance fare'
        },
        {
          type: 'time_fare',
          amount: fareEstimate.fare.time_fare,
          description: 'Time fare'
        },
        {
          type: 'total_fare',
          amount: fareEstimate.fare.total_fare,
          description: 'Total estimated fare'
        }
      ]
    };

    return {
      vehicleType: this.parseRapidoVehicleType(fareEstimate.ride_type),
      estimatedFare: fareDetails,
      estimatedArrival: fareEstimate.eta_minutes * 60 // Convert minutes to seconds
    };
  }

  /**
   * Find the best fare estimate based on vehicle type preference
   */
  private findBestRapidoEstimate(
    estimates: RapidoFareEstimate[], 
    preferredType: VehicleType
  ): RapidoFareEstimate | null {
    if (estimates.length === 0) return null;

    // Filter only available rides
    const availableEstimates = estimates.filter(estimate => estimate.available);
    if (availableEstimates.length === 0) return null;

    // Try to find exact match for preferred vehicle type
    const exactMatch = availableEstimates.find(estimate => 
      this.parseRapidoVehicleType(estimate.ride_type) === preferredType
    );
    
    if (exactMatch) return exactMatch;

    // Fallback to first available option
    return availableEstimates[0];
  }

  /**
   * Parse Rapido ride type to standard VehicleType enum
   */
  private parseRapidoVehicleType(rapidoRideType: string): VehicleType {
    const normalized = rapidoRideType.toLowerCase();
    
    if (normalized.includes('bike') || normalized.includes('motorcycle') || normalized.includes('two_wheeler')) {
      return VehicleType.BIKE;
    }
    
    if (normalized.includes('auto') || normalized.includes('rickshaw') || normalized.includes('three_wheeler')) {
      return VehicleType.AUTO;
    }
    
    if (normalized.includes('cab') || normalized.includes('car') || normalized.includes('four_wheeler')) {
      return VehicleType.ECONOMY;
    }

    // Default to bike since Rapido is primarily a bike taxi service
    return VehicleType.BIKE;
  }

  /**
   * Get Rapido ride type for vehicle type (for deep-link generation)
   */
  private getRapidoRideType(vehicleType: VehicleType): string {
    switch (vehicleType) {
      case VehicleType.BIKE:
        return 'bike';
      case VehicleType.AUTO:
        return 'auto';
      case VehicleType.ECONOMY:
        return 'cab';
      default:
        return 'bike'; // Default to bike for Rapido
    }
  }

  /**
   * Override base class method to provide Rapido-specific auth headers
   */
  protected getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    
    if (this.credentials.apiKey) {
      headers['Authorization'] = `Bearer ${this.credentials.apiKey}`;
    }
    
    return headers;
  }

  /**
   * Override vehicle type normalization for Rapido-specific mapping
   */
  protected normalizeVehicleType(vehicleType: VehicleType): string {
    switch (vehicleType) {
      case VehicleType.BIKE:
        return 'bike';
      case VehicleType.AUTO:
        return 'auto';
      case VehicleType.ECONOMY:
        return 'cab';
      default:
        return 'bike'; // Default to bike for Rapido
    }
  }

  /**
   * Override validation to ensure Rapido supports the requested vehicle type
   */
  protected validateRideRequest(request: RideRequest): void {
    super.validateRideRequest(request);
    
    // Rapido primarily supports bikes and autos, with limited cab service
    if (request.vehicleType && 
        ![VehicleType.BIKE, VehicleType.AUTO, VehicleType.ECONOMY].includes(request.vehicleType)) {
      logger.warn('Rapido does not support requested vehicle type, defaulting to bike', {
        requestId: request.requestId,
        requestedType: request.vehicleType
      });
    }
  }
}