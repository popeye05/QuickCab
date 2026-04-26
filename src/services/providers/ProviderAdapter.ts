import { RideRequest, ProviderResponse, RideOption, ProviderConfig } from '../../types';

/**
 * Standard interface that all ride-sharing provider adapters must implement
 */
export interface ProviderAdapter {
  /**
   * Authenticate with the provider's API
   */
  authenticate(): Promise<void>;

  /**
   * Get fare estimate from the provider
   * @param request Standardized ride request
   * @returns Provider-specific response with fare details
   */
  getFareEstimate(request: RideRequest): Promise<ProviderResponse>;

  /**
   * Check if the provider service is available
   * @returns True if provider is available, false otherwise
   */
  checkAvailability(): Promise<boolean>;

  /**
   * Generate deep-link URL for booking with the provider
   * @param rideOption Selected ride option details
   * @returns Deep-link URL string
   */
  generateDeepLink(rideOption: RideOption, request: RideRequest): string;

  /**
   * Get provider configuration
   */
  getConfig(): ProviderConfig;

  /**
   * Get provider name
   */
  getProviderName(): string;
}

/**
 * Request details for generating deep links
 */
export interface DeepLinkRequest {
  pickupLocation: {
    latitude: number;
    longitude: number;
    address: string;
  };
  destination: {
    latitude: number;
    longitude: number;
    address: string;
  };
  vehicleType: string;
  rideOption: RideOption;
}

/**
 * Authentication credentials for provider APIs
 */
export interface ProviderCredentials {
  apiKey?: string;
  clientId?: string;
  clientSecret?: string;
  accessToken?: string;
  refreshToken?: string;
}

/**
 * Rate limiting configuration
 */
export interface RateLimitConfig {
  requestsPerMinute: number;
  requestsPerHour: number;
  burstLimit: number;
}

/**
 * Circuit breaker configuration
 */
export interface CircuitBreakerConfig {
  failureThreshold: number;
  resetTimeout: number;
  monitoringPeriod: number;
}