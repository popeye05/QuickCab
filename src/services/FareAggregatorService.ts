import { ProviderAdapter } from './providers/ProviderAdapter';
import { UberAdapter } from './providers/UberAdapter';
import { OlaAdapter } from './providers/OlaAdapter';
import { RapidoAdapter } from './providers/RapidoAdapter';
import { RideRequest, ProviderResponse, NormalizedRide } from '../types';
import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';
import { RedisClientType } from 'redis';
import { ApiResponseValidationService, ValidationResult } from './ApiResponseValidationService';
import { CacheService } from './CacheService';
// import PerformanceMonitoringService from './PerformanceMonitoringService';

/**
 * Configuration for fare aggregation service
 */
interface AggregationConfig {
  timeout: number; // Overall timeout for all provider calls
  providerTimeout: number; // Individual provider timeout
  maxConcurrentRequests: number;
  cacheExpirationSeconds: number;
  retryAttempts: number;
}

/**
 * Result of aggregation operation
 */
interface AggregationResult {
  requestId: string;
  responses: ProviderResponse[];
  successfulProviders: string[];
  failedProviders: string[];
  totalResponseTime: number;
  cacheHits: number;
  cacheMisses: number;
}

/**
 * Service responsible for orchestrating simultaneous API calls to multiple ride-sharing providers
 * Handles timeouts, failures, and caching for optimal performance
 */
export class FareAggregatorService {
  private providers: Map<string, ProviderAdapter> = new Map();
  private redisClient: RedisClientType;
  private config: AggregationConfig;
  private validationService: ApiResponseValidationService;
  private cacheService: CacheService;
  // private performanceMonitoringService: PerformanceMonitoringService;

  constructor(config?: Partial<AggregationConfig>) {
    this.config = {
      timeout: 10000, // 10 seconds overall timeout
      providerTimeout: 8000, // 8 seconds per provider
      maxConcurrentRequests: 10,
      cacheExpirationSeconds: 300, // 5 minutes
      retryAttempts: 2,
      ...config
    };

    this.redisClient = getRedisClient();
    this.validationService = new ApiResponseValidationService();
    this.cacheService = new CacheService();
    // this.performanceMonitoringService = new PerformanceMonitoringService();
    this.initializeProviders();
  }

  /**
   * Initialize all configured provider adapters
   */
  private initializeProviders(): void {
    try {
      // Initialize Uber adapter
      const uberAdapter = new UberAdapter();
      this.providers.set('uber', uberAdapter);
      logger.info('Uber adapter initialized');

      // Initialize Ola adapter
      const olaAdapter = new OlaAdapter();
      this.providers.set('ola', olaAdapter);
      logger.info('Ola adapter initialized');

      // Initialize Rapido adapter
      const rapidoAdapter = new RapidoAdapter();
      this.providers.set('rapido', rapidoAdapter);
      logger.info('Rapido adapter initialized');

      logger.info(`FareAggregatorService initialized with ${this.providers.size} providers`);
    } catch (error) {
      logger.error('Failed to initialize providers', { error });
      throw new Error('Provider initialization failed');
    }
  }

  /**
   * Aggregate fare estimates from all configured providers
   * @param request Ride request details
   * @returns Aggregation result with all provider responses
   */
  async aggregateFares(request: RideRequest): Promise<AggregationResult> {
    const startTime = Date.now();
    logger.info('Starting fare aggregation', { requestId: request.requestId });

    try {
      // Validate request
      this.validateRideRequest(request);

      // Check cache first for each provider
      const cacheResults = await this.checkCache(request);
      
      // Determine which providers need fresh API calls
      const providersToQuery = this.getProvidersToQuery(cacheResults);
      
      // Execute concurrent API calls for providers not in cache
      const apiResults = await this.executeConcurrentCalls(request, providersToQuery);
      
      // Combine cached and fresh results
      const allResponses = [...cacheResults.responses, ...apiResults];
      
      // Validate all responses for data integrity
      const validatedResponses = this.validateAggregatedResponses(allResponses);
      
      // Cache fresh responses (only valid ones)
      await this.cacheResponses(request, apiResults.filter(r => r.success));
      
      const totalResponseTime = Date.now() - startTime;
      
      const result: AggregationResult = {
        requestId: request.requestId,
        responses: validatedResponses,
        successfulProviders: validatedResponses.filter(r => r.success).map(r => r.provider),
        failedProviders: validatedResponses.filter(r => !r.success).map(r => r.provider),
        totalResponseTime,
        cacheHits: cacheResults.responses.length,
        cacheMisses: apiResults.length
      };

      logger.info('Fare aggregation completed', {
        requestId: request.requestId,
        totalResponseTime,
        successfulProviders: result.successfulProviders.length,
        failedProviders: result.failedProviders.length,
        cacheHits: result.cacheHits,
        cacheMisses: result.cacheMisses
      });

      return result;

    } catch (error) {
      const totalResponseTime = Date.now() - startTime;
      logger.error('Fare aggregation failed', {
        requestId: request.requestId,
        totalResponseTime,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      
      throw error;
    }
  }

  /**
   * Execute concurrent API calls to multiple providers with timeout handling
   */
  private async executeConcurrentCalls(
    request: RideRequest, 
    providersToQuery: string[]
  ): Promise<ProviderResponse[]> {
    if (providersToQuery.length === 0) {
      return [];
    }

    logger.info('Executing concurrent provider calls', {
      requestId: request.requestId,
      providers: providersToQuery
    });

    // Create promises for each provider with individual timeout handling
    const providerPromises = providersToQuery.map(providerName => 
      this.queryProviderWithTimeout(providerName, request)
    );

    // Execute all promises concurrently with overall timeout
    try {
      const timeoutPromise = this.withTimeout(
        Promise.all(providerPromises),
        this.config.timeout,
        `Overall aggregation timeout for request ${request.requestId}`
      );

      const results = await timeoutPromise;
      return results;

    } catch (error) {
      logger.error('Concurrent calls execution failed', {
        requestId: request.requestId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      
      // Return error responses for all providers
      return providersToQuery.map(providerName => 
        this.createErrorResponse(providerName, request.requestId, error instanceof Error ? error : new Error('Unknown error'))
      );
    }
  }

  /**
   * Query a specific provider with timeout and retry logic
   */
  private async queryProviderWithTimeout(
    providerName: string, 
    request: RideRequest
  ): Promise<ProviderResponse> {
    const startTime = Date.now();
    const provider = this.providers.get(providerName);
    
    if (!provider) {
      logger.error('Provider not found', { provider: providerName, requestId: request.requestId });
      return this.createErrorResponse(providerName, request.requestId, 'Provider not configured');
    }

    let lastError: Error | null = null;
    let response: ProviderResponse | null = null;
    
    // Retry logic
    for (let attempt = 1; attempt <= this.config.retryAttempts; attempt++) {
      try {
        logger.debug('Querying provider', { 
          provider: providerName, 
          requestId: request.requestId, 
          attempt 
        });

        // Check provider availability first
        const isAvailable = await provider.checkAvailability();
        if (!isAvailable) {
          throw new Error(`Provider ${providerName} is not available`);
        }

        // Execute with timeout
        response = await this.withTimeout(
          provider.getFareEstimate(request),
          this.config.providerTimeout,
          `Provider ${providerName} timeout`
        );

        logger.debug('Provider response received', {
          provider: providerName,
          requestId: request.requestId,
          success: response.success,
          responseTime: response.responseTime
        });

        // Record performance metrics
        const responseTime = Date.now() - startTime;
        const routeKey = this.generateRouteKey(request.pickupLocation, request.destination, request.vehicleType);
        // await this.performanceMonitoringService.recordRequest(
        //   routeKey,
        //   providerName,
        //   responseTime,
        //   response.success,
        //   false // Not cached since this is a fresh API call
        // );

        return response;

      } catch (error) {
        lastError = error instanceof Error ? error : new Error('Unknown error');
        
        logger.warn('Provider query attempt failed', {
          provider: providerName,
          requestId: request.requestId,
          attempt,
          error: lastError.message
        });

        // Don't retry on timeout or certain errors
        if (this.isNonRetryableError(lastError)) {
          break;
        }

        // Wait before retry (exponential backoff)
        if (attempt < this.config.retryAttempts) {
          const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
          await this.sleep(delay);
        }
      }
    }

    // All attempts failed - record performance metrics for failed request
    const responseTime = Date.now() - startTime;
    const routeKey = this.generateRouteKey(request.pickupLocation, request.destination, request.vehicleType);
    // await this.performanceMonitoringService.recordRequest(
    //   routeKey,
    //   providerName,
    //   responseTime,
    //   false, // Failed
    //   false // Not cached
    // );

    return this.createErrorResponse(
      providerName, 
      request.requestId, 
      lastError || new Error('Unknown error occurred')
    );
  }

  /**
   * Check cache for existing responses using enhanced CacheService
   */
  private async checkCache(request: RideRequest): Promise<{ responses: ProviderResponse[] }> {
    const responses: ProviderResponse[] = [];
    
    try {
      const cachePromises = Array.from(this.providers.keys()).map(async (providerName) => {
        const cachedResponse = await this.cacheService.getCachedFare(
          providerName,
          request.pickupLocation,
          request.destination,
          request.vehicleType
        );
        
        if (cachedResponse) {
          // Update timestamp to current time but preserve original response time
          cachedResponse.timestamp = new Date();
          responses.push(cachedResponse);
          
          // Record performance metrics for cached response
          const routeKey = this.generateRouteKey(request.pickupLocation, request.destination, request.vehicleType);
          // await this.performanceMonitoringService.recordRequest(
          //   routeKey,
          //   providerName,
          //   cachedResponse.responseTime || 0,
          //   cachedResponse.success,
          //   true // Cached
          // );
          
          logger.debug('Enhanced cache hit', { 
            provider: providerName, 
            requestId: request.requestId
          });
        }
      });

      await Promise.all(cachePromises);
      
    } catch (error) {
      logger.error('Enhanced cache check failed', {
        requestId: request.requestId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }

    return { responses };
  }

  /**
   * Determine which providers need fresh API calls (not in cache)
   */
  private getProvidersToQuery(cacheResults: { responses: ProviderResponse[] }): string[] {
    const cachedProviders = new Set(cacheResults.responses.map(r => r.provider));
    return Array.from(this.providers.keys()).filter(provider => !cachedProviders.has(provider));
  }

  /**
   * Cache fresh API responses using enhanced CacheService
   */
  private async cacheResponses(request: RideRequest, responses: ProviderResponse[]): Promise<void> {
    try {
      const cachePromises = responses
        .filter(response => response.success) // Only cache successful responses
        .map(async (response) => {
          await this.cacheService.cacheFare(
            response.provider,
            request.pickupLocation,
            request.destination,
            response,
            request.vehicleType
          );
          
          logger.debug('Response cached with enhanced service', {
            provider: response.provider,
            requestId: request.requestId
          });
        });

      await Promise.all(cachePromises);
      
    } catch (error) {
      logger.error('Failed to cache responses with enhanced service', {
        requestId: request.requestId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      // Don't throw - caching failure shouldn't break the main flow
    }
  }

  /**
   * Generate cache key for provider response
   */
  private generateCacheKey(provider: string, request: RideRequest): string {
    // Create a deterministic key based on request parameters
    const keyData = {
      provider,
      pickup: `${request.pickupLocation.latitude},${request.pickupLocation.longitude}`,
      destination: `${request.destination.latitude},${request.destination.longitude}`,
      vehicleType: request.vehicleType || 'default'
    };
    
    return `fare:${provider}:${Buffer.from(JSON.stringify(keyData)).toString('base64')}`;
  }

  /**
   * Validate ride request data
   */
  private validateRideRequest(request: RideRequest): void {
    if (!request.requestId) {
      throw new Error('Request ID is required');
    }
    
    if (!request.pickupLocation?.latitude || !request.pickupLocation?.longitude) {
      throw new Error('Valid pickup location coordinates are required');
    }
    
    if (!request.destination?.latitude || !request.destination?.longitude) {
      throw new Error('Valid destination coordinates are required');
    }
    
    if (!request.userId) {
      throw new Error('User ID is required');
    }
  }

  /**
   * Create timeout response for provider
   */
  private createTimeoutResponse(provider: string, requestId: string): ProviderResponse {
    return {
      provider,
      requestId,
      success: false,
      error: 'Request timeout',
      timestamp: new Date(),
      responseTime: this.config.providerTimeout
    };
  }

  /**
   * Create error response for provider
   */
  private createErrorResponse(
    provider: string, 
    requestId: string, 
    error: string | Error
  ): ProviderResponse {
    const errorMessage = error instanceof Error ? error.message : 
                        typeof error === 'string' ? error : 'Unknown error';
    
    return {
      provider,
      requestId,
      success: false,
      error: errorMessage,
      timestamp: new Date(),
      responseTime: 0
    };
  }

  /**
   * Check if error should not be retried
   */
  private isNonRetryableError(error: Error): boolean {
    const nonRetryableMessages = [
      'timeout',
      'invalid request',
      'authentication failed',
      'rate limit exceeded'
    ];
    
    return nonRetryableMessages.some(msg => 
      error.message.toLowerCase().includes(msg)
    );
  }

  /**
   * Add timeout to a promise
   */
  private async withTimeout<T>(
    promise: Promise<T>, 
    timeoutMs: number, 
    timeoutMessage: string
  ): Promise<T> {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
    });
    
    return Promise.race([promise, timeoutPromise]);
  }

  /**
   * Sleep for specified milliseconds
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get list of configured providers
   */
  getConfiguredProviders(): string[] {
    return Array.from(this.providers.keys());
  }

  /**
   * Get provider adapter by name
   */
  getProvider(name: string): ProviderAdapter | undefined {
    return this.providers.get(name);
  }

  /**
   * Update aggregation configuration
   */
  updateConfig(newConfig: Partial<AggregationConfig>): void {
    this.config = { ...this.config, ...newConfig };
    logger.info('Aggregation configuration updated', { config: this.config });
  }

  /**
   * Validate aggregated responses for data integrity
   */
  private validateAggregatedResponses(responses: ProviderResponse[]): ProviderResponse[] {
    logger.info('Validating aggregated responses', { responseCount: responses.length });

    const validatedResponses: ProviderResponse[] = [];
    let validCount = 0;
    let invalidCount = 0;

    for (const response of responses) {
      try {
        const validationResult = this.validationService.validateProviderResponse(
          response, 
          response.provider
        );

        if (validationResult.isValid && validationResult.sanitizedData) {
          validatedResponses.push(validationResult.sanitizedData);
          validCount++;

          // Log warnings if any
          if (validationResult.warnings.length > 0) {
            logger.warn('Response validation warnings', {
              provider: response.provider,
              warnings: validationResult.warnings
            });
          }
        } else {
          // Create error response for invalid data
          const errorResponse: ProviderResponse = {
            provider: response.provider,
            requestId: response.requestId,
            success: false,
            error: `Data validation failed: ${validationResult.errors.map(e => e.message).join(', ')}`,
            timestamp: new Date(),
            responseTime: response.responseTime || 0
          };
          
          validatedResponses.push(errorResponse);
          invalidCount++;

          logger.error('Response validation failed', {
            provider: response.provider,
            errors: validationResult.errors
          });
        }
      } catch (error) {
        // Create error response for validation process failure
        const errorResponse: ProviderResponse = {
          provider: response.provider,
          requestId: response.requestId,
          success: false,
          error: `Validation process failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
          timestamp: new Date(),
          responseTime: response.responseTime || 0
        };
        
        validatedResponses.push(errorResponse);
        invalidCount++;

        logger.error('Response validation process failed', {
          provider: response.provider,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }

    logger.info('Response validation completed', {
      totalResponses: responses.length,
      validResponses: validCount,
      invalidResponses: invalidCount
    });

    return validatedResponses;
  }

  /**
   * Generate route key for performance monitoring (matches CacheService format)
   */
  private generateRouteKey(pickup: any, destination: any, vehicleType?: string): string {
    const routeData = {
      pickup: `${pickup.latitude.toFixed(4)},${pickup.longitude.toFixed(4)}`,
      destination: `${destination.latitude.toFixed(4)},${destination.longitude.toFixed(4)}`,
      vehicleType: vehicleType || 'default'
    };
    
    return `route:${Buffer.from(JSON.stringify(routeData)).toString('base64')}`;
  }

  /**
   * Get cache service instance
   */
  getCacheService(): CacheService {
    return this.cacheService;
  }

  /**
   * Get performance monitoring service instance
   */
  // getPerformanceMonitoringService(): PerformanceMonitoringService {
  //   return this.performanceMonitoringService;
  // }

  /**
   * Warm cache for popular routes
   */
  async warmCache(): Promise<void> {
    const providers = this.getConfiguredProviders();
    await this.cacheService.warmPopularRoutes(providers);
  }

  /**
   * Get cache statistics
   */
  async getCacheStats(): Promise<any> {
    return await this.cacheService.getCacheStats();
  }

  /**
   * Get performance metrics
   */
  async getPerformanceMetrics(): Promise<any> {
    // return await this.performanceMonitoringService.getCurrentMetrics();
    return null; // Temporarily disabled
  }

  /**
   * Invalidate cache with specified strategy
   */
  async invalidateCache(strategy: 'time' | 'event' | 'popularity' | 'all' = 'time'): Promise<number> {
    return await this.cacheService.invalidateCache(strategy);
  }

  /**
   * Health check for all providers and services
   */
  async healthCheck(): Promise<{ 
    providers: { [provider: string]: boolean };
    cache: boolean;
    // performanceMonitoring: boolean;
  }> {
    const providerHealthStatus: { [provider: string]: boolean } = {};
    
    const healthPromises = Array.from(this.providers.entries()).map(async ([name, provider]) => {
      try {
        const isHealthy = await provider.checkAvailability();
        providerHealthStatus[name] = isHealthy;
      } catch (error) {
        logger.warn('Provider health check failed', { provider: name, error });
        providerHealthStatus[name] = false;
      }
    });
    
    await Promise.all(healthPromises);
    
    // Check cache and performance monitoring health
    const cacheHealth = await this.cacheService.healthCheck();
    // const perfMonitoringHealth = await this.performanceMonitoringService.healthCheck();
    
    return {
      providers: providerHealthStatus,
      cache: cacheHealth,
      // performanceMonitoring: perfMonitoringHealth
    };
  }
}