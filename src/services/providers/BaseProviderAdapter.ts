import { 
  ProviderAdapter, 
  ProviderCredentials, 
  RateLimitConfig, 
  CircuitBreakerConfig 
} from './ProviderAdapter';
import { 
  RideRequest, 
  ProviderResponse, 
  RideOption, 
  ProviderConfig,
  VehicleType 
} from '../../types';
import { logger } from '../../utils/logger';
import { ApiResponseValidationService, ValidationResult } from '../ApiResponseValidationService';

/**
 * Circuit breaker states
 */
enum CircuitBreakerState {
  CLOSED = 'closed',
  OPEN = 'open',
  HALF_OPEN = 'half_open'
}

/**
 * Rate limiter implementation using token bucket algorithm
 */
class RateLimiter {
  private tokens: number;
  private lastRefill: number;
  private readonly maxTokens: number;
  private readonly refillRate: number; // tokens per second

  constructor(private config: RateLimitConfig) {
    this.maxTokens = config.burstLimit;
    this.tokens = this.maxTokens;
    this.lastRefill = Date.now();
    this.refillRate = config.requestsPerMinute / 60; // Convert to per second
  }

  /**
   * Check if request is allowed under rate limit
   */
  async isAllowed(): Promise<boolean> {
    this.refillTokens();
    
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    
    return false;
  }

  private refillTokens(): void {
    const now = Date.now();
    const timePassed = (now - this.lastRefill) / 1000; // Convert to seconds
    const tokensToAdd = timePassed * this.refillRate;
    
    this.tokens = Math.min(this.maxTokens, this.tokens + tokensToAdd);
    this.lastRefill = now;
  }

  /**
   * Get time until next token is available (in milliseconds)
   */
  getRetryAfter(): number {
    if (this.tokens >= 1) return 0;
    return Math.ceil((1 - this.tokens) / this.refillRate * 1000);
  }
}

/**
 * Circuit breaker implementation for API failure handling
 */
class CircuitBreaker {
  private state: CircuitBreakerState = CircuitBreakerState.CLOSED;
  private failureCount: number = 0;
  private lastFailureTime: number = 0;
  private successCount: number = 0;

  constructor(private config: CircuitBreakerConfig) {}

  /**
   * Execute a function with circuit breaker protection
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === CircuitBreakerState.OPEN) {
      if (this.shouldAttemptReset()) {
        this.state = CircuitBreakerState.HALF_OPEN;
        this.successCount = 0;
      } else {
        throw new Error('Circuit breaker is OPEN - service unavailable');
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    this.failureCount = 0;
    
    if (this.state === CircuitBreakerState.HALF_OPEN) {
      this.successCount++;
      if (this.successCount >= 3) { // Require 3 successes to close
        this.state = CircuitBreakerState.CLOSED;
      }
    }
  }

  private onFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    
    if (this.failureCount >= this.config.failureThreshold) {
      this.state = CircuitBreakerState.OPEN;
    }
  }

  private shouldAttemptReset(): boolean {
    return Date.now() - this.lastFailureTime >= this.config.resetTimeout;
  }

  getState(): CircuitBreakerState {
    return this.state;
  }
}

/**
 * Abstract base class providing common functionality for all provider adapters
 */
export abstract class BaseProviderAdapter implements ProviderAdapter {
  protected credentials: ProviderCredentials;
  protected rateLimiter: RateLimiter;
  protected circuitBreaker: CircuitBreaker;
  protected isAuthenticated: boolean = false;
  protected authExpiresAt?: Date;
  protected validationService: ApiResponseValidationService;

  constructor(
    protected config: ProviderConfig,
    credentials: ProviderCredentials,
    rateLimitConfig: RateLimitConfig,
    circuitBreakerConfig: CircuitBreakerConfig
  ) {
    this.credentials = credentials;
    this.rateLimiter = new RateLimiter(rateLimitConfig);
    this.circuitBreaker = new CircuitBreaker(circuitBreakerConfig);
    this.validationService = new ApiResponseValidationService();
  }

  /**
   * Abstract methods that must be implemented by concrete providers
   */
  abstract authenticate(): Promise<void>;
  abstract getFareEstimate(request: RideRequest): Promise<ProviderResponse>;
  abstract generateDeepLink(rideOption: RideOption, request: RideRequest): string;

  /**
   * Check if the provider service is available
   */
  async checkAvailability(): Promise<boolean> {
    try {
      return await this.circuitBreaker.execute(async () => {
        // Simple health check - attempt to authenticate or ping endpoint
        if (!this.isAuthenticated || this.isAuthExpired()) {
          await this.authenticate();
        }
        return true;
      });
    } catch (error) {
      logger.warn(`Provider ${this.config.name} is unavailable`, { error });
      return false;
    }
  }

  /**
   * Get provider configuration
   */
  getConfig(): ProviderConfig {
    return { ...this.config };
  }

  /**
   * Get provider name
   */
  getProviderName(): string {
    return this.config.name;
  }

  /**
   * Protected helper methods for concrete implementations
   */

  /**
   * Make authenticated HTTP request with rate limiting and circuit breaker
   */
  protected async makeRequest<T>(
    url: string,
    options: RequestInit = {}
  ): Promise<T> {
    // Check rate limit
    if (!(await this.rateLimiter.isAllowed())) {
      const retryAfter = this.rateLimiter.getRetryAfter();
      throw new Error(`Rate limit exceeded. Retry after ${retryAfter}ms`);
    }

    // Ensure authentication
    if (!this.isAuthenticated || this.isAuthExpired()) {
      await this.authenticate();
    }

    // Execute request with circuit breaker protection
    return await this.circuitBreaker.execute(async (): Promise<T> => {
      const startTime = Date.now();
      
      try {
        // Create AbortController for timeout
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);

        const response = await fetch(url, {
          ...options,
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            ...this.getAuthHeaders(),
            ...options.headers,
          },
        });

        clearTimeout(timeoutId);
        const responseTime = Date.now() - startTime;
        
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const data = await response.json() as T;
        
        logger.info(`API request successful`, {
          provider: this.config.name,
          url,
          responseTime,
          status: response.status
        });

        return data;
      } catch (error) {
        const responseTime = Date.now() - startTime;
        
        logger.error(`API request failed`, {
          provider: this.config.name,
          url,
          responseTime,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
        
        throw error;
      }
    });
  }

  /**
   * Get authentication headers for API requests
   */
  protected getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    
    if (this.credentials.apiKey) {
      headers['Authorization'] = `Bearer ${this.credentials.apiKey}`;
    }
    
    if (this.credentials.accessToken) {
      headers['Authorization'] = `Bearer ${this.credentials.accessToken}`;
    }
    
    return headers;
  }

  /**
   * Check if authentication has expired
   */
  protected isAuthExpired(): boolean {
    if (!this.authExpiresAt) return false;
    return new Date() >= this.authExpiresAt;
  }

  /**
   * Set authentication expiration time
   */
  protected setAuthExpiration(expiresIn: number): void {
    this.authExpiresAt = new Date(Date.now() + expiresIn * 1000);
  }

  /**
   * Create successful response
   */
  protected createSuccessResponse(
    requestId: string,
    data: RideOption,
    responseTime: number
  ): ProviderResponse {
    const response = {
      provider: this.config.name,
      requestId,
      success: true,
      data,
      timestamp: new Date(),
      responseTime
    };

    // Validate the response before returning
    return this.validateAndSanitizeResponse(response);
  }

  /**
   * Create standardized error response
   */
  protected createErrorResponse(
    requestId: string,
    error: string | Error
  ): ProviderResponse {
    const errorMessage = error instanceof Error ? error.message : error;
    
    const response = {
      provider: this.config.name,
      requestId,
      success: false,
      error: errorMessage,
      timestamp: new Date(),
      responseTime: 0
    };

    // Validate the response before returning
    return this.validateAndSanitizeResponse(response);
  }

  /**
   * Validate and sanitize provider response using validation service
   */
  protected validateAndSanitizeResponse(response: any): ProviderResponse {
    try {
      const validationResult = this.validationService.validateProviderResponse(response, this.config.name);
      
      if (!validationResult.isValid) {
        logger.error('Provider response validation failed', {
          provider: this.config.name,
          errors: validationResult.errors,
          warnings: validationResult.warnings
        });

        // Return error response for invalid data
        return {
          provider: this.config.name,
          requestId: response.requestId || '',
          success: false,
          error: `Response validation failed: ${validationResult.errors.map(e => e.message).join(', ')}`,
          timestamp: new Date(),
          responseTime: response.responseTime || 0
        };
      }

      // Log warnings if any
      if (validationResult.warnings.length > 0) {
        logger.warn('Provider response validation warnings', {
          provider: this.config.name,
          warnings: validationResult.warnings
        });
      }

      // Return sanitized response
      return validationResult.sanitizedData || response;

    } catch (error) {
      logger.error('Response validation process failed', {
        provider: this.config.name,
        error: error instanceof Error ? error.message : 'Unknown error'
      });

      // Return error response if validation process fails
      return {
        provider: this.config.name,
        requestId: response.requestId || '',
        success: false,
        error: 'Response validation process failed',
        timestamp: new Date(),
        responseTime: response.responseTime || 0
      };
    }
  }

  /**
   * Validate ride request data
   */
  protected validateRideRequest(request: RideRequest): void {
    if (!request.pickupLocation?.latitude || !request.pickupLocation?.longitude) {
      throw new Error('Invalid pickup location coordinates');
    }
    
    if (!request.destination?.latitude || !request.destination?.longitude) {
      throw new Error('Invalid destination coordinates');
    }
    
    if (!request.requestId) {
      throw new Error('Request ID is required');
    }
  }

  /**
   * Normalize vehicle type to provider-specific format
   */
  protected normalizeVehicleType(vehicleType: VehicleType): string {
    // Default implementation - override in concrete classes
    return vehicleType.toString();
  }

  /**
   * Parse provider-specific vehicle type to standard format
   */
  protected parseVehicleType(providerVehicleType: string): VehicleType {
    // Default implementation - override in concrete classes
    const normalized = providerVehicleType.toLowerCase();
    
    switch (normalized) {
      case 'economy':
      case 'basic':
      case 'standard':
        return VehicleType.ECONOMY;
      case 'premium':
      case 'comfort':
        return VehicleType.PREMIUM;
      case 'suv':
      case 'xl':
        return VehicleType.SUV;
      case 'luxury':
      case 'black':
        return VehicleType.LUXURY;
      case 'bike':
      case 'motorcycle':
        return VehicleType.BIKE;
      case 'auto':
      case 'rickshaw':
        return VehicleType.AUTO;
      default:
        return VehicleType.ECONOMY;
    }
  }
}