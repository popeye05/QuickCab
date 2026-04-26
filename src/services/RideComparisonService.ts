import { 
  RideRequest, 
  RequestStatus, 
  NormalizedRide, 
  SortCriteria, 
  FilterOptions,
  SavingsInfo,
  Location,
  VehicleType,
  UserPreferences
} from '../types';
import { FareAggregatorService } from './FareAggregatorService';
import { ComparisonEngine } from './ComparisonEngine';
import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';
import { v4 as uuidv4 } from 'uuid';
import { RedisClientType } from 'redis';

/**
 * Comparison request details stored in Redis
 */
interface ComparisonRequest {
  requestId: string;
  userId: string;
  status: RequestStatus;
  pickupLocation: Location;
  destination: Location;
  vehicleType?: VehicleType;
  preferences: UserPreferences;
  createdAt: Date;
  updatedAt: Date;
  results?: {
    rides: NormalizedRide[];
    savings: SavingsInfo;
    totalProviders: number;
    successfulProviders: number;
    failedProviders: number;
  };
  error?: string;
}

/**
 * Real-time update for price changes
 */
interface PriceUpdate {
  requestId: string;
  provider: string;
  oldPrice: number;
  newPrice: number;
  timestamp: Date;
  changePercentage: number;
}

/**
 * Service responsible for managing ride comparison requests and their lifecycle
 * Handles asynchronous processing, status tracking, and real-time updates
 */
export class RideComparisonService {
  private fareAggregator: FareAggregatorService;
  private comparisonEngine: ComparisonEngine;
  private redisClient: RedisClientType;
  private readonly REQUEST_TTL = 3600; // 1 hour in seconds
  private readonly PRICE_CHANGE_THRESHOLD = 0.05; // 5% change threshold

  constructor() {
    this.fareAggregator = new FareAggregatorService();
    this.comparisonEngine = new ComparisonEngine();
    this.redisClient = getRedisClient();
    
    logger.info('RideComparisonService initialized');
  }

  /**
   * Initiate a new ride comparison request
   * Requirements 6.2, 6.3: Asynchronous request processing with real-time updates
   */
  async initiateComparison(
    userId: string,
    pickupLocation: Location,
    destination: Location,
    vehicleType?: VehicleType,
    preferences?: Partial<UserPreferences>
  ): Promise<{ requestId: string; status: RequestStatus }> {
    const requestId = uuidv4();
    
    logger.info('Initiating ride comparison', {
      requestId,
      userId,
      pickup: `${pickupLocation.latitude},${pickupLocation.longitude}`,
      destination: `${destination.latitude},${destination.longitude}`,
      vehicleType
    });

    try {
      // Create default preferences if not provided
      const defaultPreferences: UserPreferences = {
        preferredProviders: ['uber', 'ola', 'rapido'],
        defaultSortCriteria: SortCriteria.PRICE,
        maxWaitTime: 900, // 15 minutes
        priceRange: { min: 0, max: 10000 },
        vehicleTypePreferences: [VehicleType.ECONOMY, VehicleType.PREMIUM],
        ...preferences
      };

      // Create comparison request record
      const comparisonRequest: ComparisonRequest = {
        requestId,
        userId,
        status: RequestStatus.PENDING,
        pickupLocation,
        destination,
        vehicleType,
        preferences: defaultPreferences,
        createdAt: new Date(),
        updatedAt: new Date()
      };

      // Store request in Redis
      await this.storeComparisonRequest(comparisonRequest);

      // Start asynchronous processing (don't await)
      this.processComparisonAsync(comparisonRequest).catch(error => {
        logger.error('Async comparison processing failed', {
          requestId,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      });

      return {
        requestId,
        status: RequestStatus.PENDING
      };

    } catch (error) {
      logger.error('Failed to initiate ride comparison', {
        requestId,
        userId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      throw error;
    }
  }

  /**
   * Get the current status and results of a comparison request
   * Requirement 6.4: Status endpoint for checking comparison progress
   */
  async getComparisonStatus(requestId: string): Promise<ComparisonRequest | null> {
    try {
      logger.debug('Retrieving comparison status', { requestId });

      const request = await this.getComparisonRequest(requestId);
      
      if (!request) {
        logger.warn('Comparison request not found', { requestId });
        return null;
      }

      // Check if request has expired
      const now = new Date();
      const createdAt = new Date(request.createdAt);
      const ageInSeconds = (now.getTime() - createdAt.getTime()) / 1000;
      
      if (ageInSeconds > this.REQUEST_TTL) {
        logger.warn('Comparison request expired', { requestId, ageInSeconds });
        await this.deleteComparisonRequest(requestId);
        return null;
      }

      return request;

    } catch (error) {
      logger.error('Failed to get comparison status', {
        requestId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      throw error;
    }
  }

  /**
   * Process comparison request asynchronously
   */
  private async processComparisonAsync(request: ComparisonRequest): Promise<void> {
    const { requestId } = request;
    
    try {
      logger.info('Starting async comparison processing', { requestId });

      // Update status to processing
      await this.updateRequestStatus(requestId, RequestStatus.PROCESSING);

      // Create ride request for aggregator
      const rideRequest: RideRequest = {
        requestId,
        userId: request.userId,
        pickupLocation: request.pickupLocation,
        destination: request.destination,
        requestedTime: new Date(),
        vehicleType: request.vehicleType,
        preferences: request.preferences,
        status: RequestStatus.PROCESSING
      };

      // Aggregate fares from all providers
      const aggregationResult = await this.fareAggregator.aggregateFares(rideRequest);
      
      logger.info('Fare aggregation completed', {
        requestId,
        successfulProviders: aggregationResult.successfulProviders.length,
        failedProviders: aggregationResult.failedProviders.length,
        totalResponseTime: aggregationResult.totalResponseTime
      });

      // Normalize and process the data
      const normalizedRides = await this.comparisonEngine.normalizeData(aggregationResult.responses);
      
      if (normalizedRides.length === 0) {
        throw new Error('No valid ride options available from any provider');
      }

      // Apply user preferences for sorting and filtering
      const filteredRides = this.comparisonEngine.filterResults(
        normalizedRides, 
        this.createFilterOptions(request.preferences)
      );
      
      const sortedRides = this.comparisonEngine.sortResults(
        filteredRides, 
        request.preferences.defaultSortCriteria
      );

      // Calculate savings information
      const savings = this.comparisonEngine.calculateSavings(sortedRides);

      // Store results and update status
      const results = {
        rides: sortedRides,
        savings,
        totalProviders: aggregationResult.responses.length,
        successfulProviders: aggregationResult.successfulProviders.length,
        failedProviders: aggregationResult.failedProviders.length
      };

      await this.updateRequestResults(requestId, results);
      await this.updateRequestStatus(requestId, RequestStatus.COMPLETED);

      logger.info('Comparison processing completed successfully', {
        requestId,
        ridesFound: sortedRides.length,
        totalSavings: savings.totalSavings,
        processingTime: aggregationResult.totalResponseTime
      });

      // Start monitoring for price changes (don't await)
      this.monitorPriceChanges(requestId, sortedRides).catch(error => {
        logger.warn('Price monitoring failed', { requestId, error });
      });

    } catch (error) {
      logger.error('Comparison processing failed', {
        requestId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });

      // Update request with error status
      await this.updateRequestError(requestId, error instanceof Error ? error.message : 'Unknown error');
      await this.updateRequestStatus(requestId, RequestStatus.FAILED);
    }
  }

  /**
   * Monitor for price changes and send real-time updates
   * Requirement 6.5: Real-time updates for price changes
   */
  private async monitorPriceChanges(requestId: string, originalRides: NormalizedRide[]): Promise<void> {
    const monitoringDuration = 300000; // 5 minutes
    const checkInterval = 30000; // 30 seconds
    const startTime = Date.now();

    logger.info('Starting price change monitoring', {
      requestId,
      duration: monitoringDuration,
      interval: checkInterval
    });

    while (Date.now() - startTime < monitoringDuration) {
      try {
        await new Promise(resolve => setTimeout(resolve, checkInterval));

        // Check if request still exists
        const request = await this.getComparisonRequest(requestId);
        if (!request || request.status !== RequestStatus.COMPLETED) {
          logger.info('Stopping price monitoring - request no longer active', { requestId });
          break;
        }

        // Get fresh price data (simplified - in real implementation would be more efficient)
        const rideRequest: RideRequest = {
          requestId: `${requestId}-monitor`,
          userId: request.userId,
          pickupLocation: request.pickupLocation,
          destination: request.destination,
          requestedTime: new Date(),
          vehicleType: request.vehicleType,
          preferences: request.preferences,
          status: RequestStatus.PROCESSING
        };

        const freshData = await this.fareAggregator.aggregateFares(rideRequest);
        const freshRides = await this.comparisonEngine.normalizeData(freshData.responses);

        // Compare prices and detect significant changes
        const priceUpdates = this.detectPriceChanges(originalRides, freshRides);
        
        if (priceUpdates.length > 0) {
          logger.info('Price changes detected', {
            requestId,
            changes: priceUpdates.length
          });

          // Store price updates (in real implementation, would also notify via WebSocket)
          await this.storePriceUpdates(requestId, priceUpdates);
        }

      } catch (error) {
        logger.warn('Price monitoring iteration failed', {
          requestId,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }

    logger.info('Price monitoring completed', { requestId });
  }

  /**
   * Detect significant price changes between original and fresh data
   */
  private detectPriceChanges(originalRides: NormalizedRide[], freshRides: NormalizedRide[]): PriceUpdate[] {
    const updates: PriceUpdate[] = [];
    
    for (const originalRide of originalRides) {
      const freshRide = freshRides.find(r => 
        r.provider === originalRide.provider && 
        r.vehicleType === originalRide.vehicleType
      );
      
      if (freshRide && originalRide.price > 0) {
        const changePercentage = Math.abs(freshRide.price - originalRide.price) / originalRide.price;
        
        if (changePercentage >= this.PRICE_CHANGE_THRESHOLD) {
          updates.push({
            requestId: originalRide.originalResponse.requestId,
            provider: originalRide.provider,
            oldPrice: originalRide.price,
            newPrice: freshRide.price,
            timestamp: new Date(),
            changePercentage: Math.round(changePercentage * 100 * 100) / 100 // Round to 2 decimal places
          });
        }
      }
    }
    
    return updates;
  }

  /**
   * Create filter options from user preferences
   */
  private createFilterOptions(preferences: UserPreferences): FilterOptions {
    return {
      vehicleTypes: preferences.vehicleTypePreferences,
      priceRange: preferences.priceRange,
      maxWaitTime: preferences.maxWaitTime,
      providers: preferences.preferredProviders
    };
  }

  /**
   * Store comparison request in Redis
   */
  private async storeComparisonRequest(request: ComparisonRequest): Promise<void> {
    const key = `comparison:${request.requestId}`;
    const value = JSON.stringify(request);
    
    await this.redisClient.setEx(key, this.REQUEST_TTL, value);
    
    logger.debug('Comparison request stored', {
      requestId: request.requestId,
      ttl: this.REQUEST_TTL
    });
  }

  /**
   * Retrieve comparison request from Redis
   */
  private async getComparisonRequest(requestId: string): Promise<ComparisonRequest | null> {
    const key = `comparison:${requestId}`;
    const value = await this.redisClient.get(key);
    
    if (!value) {
      return null;
    }
    
    try {
      const request = JSON.parse(value) as ComparisonRequest;
      // Convert date strings back to Date objects
      request.createdAt = new Date(request.createdAt);
      request.updatedAt = new Date(request.updatedAt);
      return request;
    } catch (error) {
      logger.error('Failed to parse comparison request', { requestId, error });
      return null;
    }
  }

  /**
   * Update request status
   */
  private async updateRequestStatus(requestId: string, status: RequestStatus): Promise<void> {
    const request = await this.getComparisonRequest(requestId);
    if (!request) {
      throw new Error(`Request ${requestId} not found`);
    }
    
    request.status = status;
    request.updatedAt = new Date();
    
    await this.storeComparisonRequest(request);
    
    logger.debug('Request status updated', { requestId, status });
  }

  /**
   * Update request with results
   */
  private async updateRequestResults(
    requestId: string, 
    results: ComparisonRequest['results']
  ): Promise<void> {
    const request = await this.getComparisonRequest(requestId);
    if (!request) {
      throw new Error(`Request ${requestId} not found`);
    }
    
    request.results = results;
    request.updatedAt = new Date();
    
    await this.storeComparisonRequest(request);
    
    logger.debug('Request results updated', { requestId });
  }

  /**
   * Update request with error
   */
  private async updateRequestError(requestId: string, error: string): Promise<void> {
    const request = await this.getComparisonRequest(requestId);
    if (!request) {
      throw new Error(`Request ${requestId} not found`);
    }
    
    request.error = error;
    request.updatedAt = new Date();
    
    await this.storeComparisonRequest(request);
    
    logger.debug('Request error updated', { requestId, error });
  }

  /**
   * Delete comparison request from Redis
   */
  private async deleteComparisonRequest(requestId: string): Promise<void> {
    const key = `comparison:${requestId}`;
    await this.redisClient.del(key);
    
    logger.debug('Comparison request deleted', { requestId });
  }

  /**
   * Store price updates for a request
   */
  private async storePriceUpdates(requestId: string, updates: PriceUpdate[]): Promise<void> {
    const key = `price_updates:${requestId}`;
    const value = JSON.stringify(updates);
    
    // Store with shorter TTL since these are temporary notifications
    await this.redisClient.setEx(key, 1800, value); // 30 minutes
    
    logger.debug('Price updates stored', { requestId, updateCount: updates.length });
  }

  /**
   * Get price updates for a request
   */
  async getPriceUpdates(requestId: string): Promise<PriceUpdate[]> {
    const key = `price_updates:${requestId}`;
    const value = await this.redisClient.get(key);
    
    if (!value) {
      return [];
    }
    
    try {
      const updates = JSON.parse(value) as PriceUpdate[];
      // Convert date strings back to Date objects
      return updates.map(update => ({
        ...update,
        timestamp: new Date(update.timestamp)
      }));
    } catch (error) {
      logger.error('Failed to parse price updates', { requestId, error });
      return [];
    }
  }

  /**
   * Health check for the service
   */
  async healthCheck(): Promise<{ status: string; services: { [key: string]: boolean } }> {
    const fareAggregatorHealth = await this.fareAggregator.healthCheck();
    const comparisonEngineHealth = await this.comparisonEngine.healthCheck();
    
    return {
      status: 'healthy',
      services: {
        fareAggregator: Object.values(fareAggregatorHealth).some(status => status),
        comparisonEngine: comparisonEngineHealth.status === 'healthy',
        redis: true // Assume healthy if we can call this method
      }
    };
  }
}