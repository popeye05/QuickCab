import { RedisClientType } from 'redis';
import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';
import { RideRequest, ProviderResponse, Location } from '../types';

/**
 * Cache configuration options
 */
interface CacheConfig {
  defaultTtl: number; // Default TTL in seconds
  routeCacheTtl: number; // Route-specific cache TTL
  popularRouteTtl: number; // Popular route extended TTL
  maxCacheSize: number; // Maximum cache entries
  compressionEnabled: boolean;
  metricsEnabled: boolean;
}

/**
 * Cache metrics for monitoring
 */
interface CacheMetrics {
  hits: number;
  misses: number;
  sets: number;
  deletes: number;
  evictions: number;
  totalRequests: number;
  hitRate: number;
  avgResponseTime: number;
}

/**
 * Route popularity data
 */
interface RoutePopularity {
  routeKey: string;
  requestCount: number;
  lastAccessed: Date;
  avgResponseTime: number;
  providers: string[];
}

/**
 * Cache invalidation strategy
 */
interface InvalidationStrategy {
  timeBasedInvalidation: boolean;
  eventBasedInvalidation: boolean;
  popularityBasedInvalidation: boolean;
  maxAge: number; // Maximum age before forced invalidation
}

/**
 * Enhanced Redis caching service with route-based caching, cache warming,
 * performance monitoring, and intelligent invalidation strategies
 */
export class CacheService {
  private redisClient: RedisClientType;
  private config: CacheConfig;
  private metrics: CacheMetrics;
  private invalidationStrategy: InvalidationStrategy;
  private popularRoutes: Map<string, RoutePopularity> = new Map();
  private warmingInProgress: Set<string> = new Set();

  // Cache key prefixes
  private static readonly FARE_PREFIX = 'fare:';
  private static readonly ROUTE_PREFIX = 'route:';
  private static readonly POPULARITY_PREFIX = 'popularity:';
  private static readonly METRICS_PREFIX = 'metrics:';
  private static readonly WARMING_PREFIX = 'warming:';

  constructor(config?: Partial<CacheConfig>) {
    this.redisClient = getRedisClient();
    
    this.config = {
      defaultTtl: 300, // 5 minutes
      routeCacheTtl: 600, // 10 minutes for routes
      popularRouteTtl: 1800, // 30 minutes for popular routes
      maxCacheSize: 10000,
      compressionEnabled: true,
      metricsEnabled: true,
      ...config
    };

    this.invalidationStrategy = {
      timeBasedInvalidation: true,
      eventBasedInvalidation: true,
      popularityBasedInvalidation: true,
      maxAge: 3600 // 1 hour max age
    };

    this.metrics = {
      hits: 0,
      misses: 0,
      sets: 0,
      deletes: 0,
      evictions: 0,
      totalRequests: 0,
      hitRate: 0,
      avgResponseTime: 0
    };

    this.initializeMetrics();
  }

  /**
   * Initialize metrics from Redis if available
   */
  private async initializeMetrics(): Promise<void> {
    try {
      const metricsData = await this.redisClient.get(`${CacheService.METRICS_PREFIX}global`);
      if (metricsData) {
        this.metrics = { ...this.metrics, ...JSON.parse(metricsData) };
      }
    } catch (error) {
      logger.warn('Failed to initialize metrics from cache', { error });
    }
  }

  /**
   * Generate route-based cache key
   */
  private generateRouteKey(pickup: Location, destination: Location, vehicleType?: string): string {
    const routeData = {
      pickup: `${pickup.latitude.toFixed(4)},${pickup.longitude.toFixed(4)}`,
      destination: `${destination.latitude.toFixed(4)},${destination.longitude.toFixed(4)}`,
      vehicleType: vehicleType || 'default'
    };
    
    return `${CacheService.ROUTE_PREFIX}${Buffer.from(JSON.stringify(routeData)).toString('base64')}`;
  }

  /**
   * Generate provider-specific cache key
   */
  private generateProviderKey(provider: string, routeKey: string): string {
    return `${CacheService.FARE_PREFIX}${provider}:${routeKey}`;
  }

  /**
   * Get cached fare for a specific provider and route
   */
  async getCachedFare(
    provider: string, 
    pickup: Location, 
    destination: Location, 
    vehicleType?: string
  ): Promise<ProviderResponse | null> {
    const startTime = Date.now();
    
    try {
      const routeKey = this.generateRouteKey(pickup, destination, vehicleType);
      const cacheKey = this.generateProviderKey(provider, routeKey);
      
      const cachedData = await this.redisClient.get(cacheKey);
      
      if (cachedData) {
        const response = JSON.parse(cachedData) as ProviderResponse;
        
        // Update metrics
        this.updateMetrics('hit', Date.now() - startTime);
        
        // Update route popularity
        await this.updateRoutePopularity(routeKey, provider);
        
        logger.debug('Cache hit', { 
          provider, 
          routeKey, 
          cacheKey,
          responseTime: Date.now() - startTime
        });
        
        return response;
      } else {
        // Update metrics
        this.updateMetrics('miss', Date.now() - startTime);
        
        logger.debug('Cache miss', { 
          provider, 
          routeKey, 
          cacheKey,
          responseTime: Date.now() - startTime
        });
        
        return null;
      }
    } catch (error) {
      logger.error('Failed to get cached fare', { 
        provider, 
        error: error instanceof Error ? error.message : 'Unknown error',
        responseTime: Date.now() - startTime
      });
      
      this.updateMetrics('miss', Date.now() - startTime);
      return null;
    }
  }

  /**
   * Cache fare response with intelligent TTL based on route popularity
   */
  async cacheFare(
    provider: string,
    pickup: Location,
    destination: Location,
    response: ProviderResponse,
    vehicleType?: string
  ): Promise<void> {
    const startTime = Date.now();
    
    try {
      const routeKey = this.generateRouteKey(pickup, destination, vehicleType);
      const cacheKey = this.generateProviderKey(provider, routeKey);
      
      // Determine TTL based on route popularity
      const ttl = await this.calculateTtl(routeKey);
      
      // Compress data if enabled
      const cacheData = this.config.compressionEnabled 
        ? await this.compressData(JSON.stringify(response))
        : JSON.stringify(response);
      
      await this.redisClient.setEx(cacheKey, ttl, cacheData);
      
      // Update metrics
      this.updateMetrics('set', Date.now() - startTime);
      
      // Update route popularity
      await this.updateRoutePopularity(routeKey, provider);
      
      logger.debug('Fare cached', { 
        provider, 
        routeKey, 
        cacheKey, 
        ttl,
        responseTime: Date.now() - startTime
      });
      
    } catch (error) {
      logger.error('Failed to cache fare', { 
        provider, 
        error: error instanceof Error ? error.message : 'Unknown error',
        responseTime: Date.now() - startTime
      });
    }
  }

  /**
   * Calculate TTL based on route popularity and other factors
   */
  private async calculateTtl(routeKey: string): Promise<number> {
    try {
      const popularity = await this.getRoutePopularity(routeKey);
      
      if (popularity && popularity.requestCount > 10) {
        // Popular route - use extended TTL
        return this.config.popularRouteTtl;
      } else if (popularity && popularity.requestCount > 5) {
        // Moderately popular route - use route TTL
        return this.config.routeCacheTtl;
      } else {
        // New or unpopular route - use default TTL
        return this.config.defaultTtl;
      }
    } catch (error) {
      logger.warn('Failed to calculate TTL, using default', { error });
      return this.config.defaultTtl;
    }
  }

  /**
   * Update route popularity metrics
   */
  private async updateRoutePopularity(routeKey: string, provider: string): Promise<void> {
    try {
      const popularityKey = `${CacheService.POPULARITY_PREFIX}${routeKey}`;
      const existingData = await this.redisClient.get(popularityKey);
      
      let popularity: RoutePopularity;
      
      if (existingData) {
        popularity = JSON.parse(existingData);
        popularity.requestCount++;
        popularity.lastAccessed = new Date();
        
        // Add provider if not already tracked
        if (!popularity.providers.includes(provider)) {
          popularity.providers.push(provider);
        }
      } else {
        popularity = {
          routeKey,
          requestCount: 1,
          lastAccessed: new Date(),
          avgResponseTime: 0,
          providers: [provider]
        };
      }
      
      // Cache popularity data for 24 hours
      await this.redisClient.setEx(
        popularityKey, 
        86400, 
        JSON.stringify(popularity)
      );
      
      // Update local cache
      this.popularRoutes.set(routeKey, popularity);
      
    } catch (error) {
      logger.warn('Failed to update route popularity', { routeKey, provider, error });
    }
  }

  /**
   * Get route popularity data
   */
  private async getRoutePopularity(routeKey: string): Promise<RoutePopularity | null> {
    try {
      // Check local cache first
      if (this.popularRoutes.has(routeKey)) {
        return this.popularRoutes.get(routeKey)!;
      }
      
      // Check Redis
      const popularityKey = `${CacheService.POPULARITY_PREFIX}${routeKey}`;
      const data = await this.redisClient.get(popularityKey);
      
      if (data) {
        const popularity = JSON.parse(data) as RoutePopularity;
        this.popularRoutes.set(routeKey, popularity);
        return popularity;
      }
      
      return null;
    } catch (error) {
      logger.warn('Failed to get route popularity', { routeKey, error });
      return null;
    }
  }

  /**
   * Warm cache for popular routes
   */
  async warmPopularRoutes(providers: string[]): Promise<void> {
    logger.info('Starting cache warming for popular routes', { providers });
    
    try {
      const popularRoutes = await this.getTopPopularRoutes(10);
      
      for (const route of popularRoutes) {
        if (this.warmingInProgress.has(route.routeKey)) {
          continue; // Skip if already warming
        }
        
        this.warmingInProgress.add(route.routeKey);
        
        // Warm cache for each provider asynchronously
        this.warmRouteForProviders(route, providers)
          .finally(() => {
            this.warmingInProgress.delete(route.routeKey);
          });
      }
      
    } catch (error) {
      logger.error('Failed to warm popular routes', { error });
    }
  }

  /**
   * Get top popular routes
   */
  private async getTopPopularRoutes(limit: number): Promise<RoutePopularity[]> {
    try {
      const pattern = `${CacheService.POPULARITY_PREFIX}*`;
      const keys = await this.redisClient.keys(pattern);
      
      const routes: RoutePopularity[] = [];
      
      for (const key of keys) {
        const data = await this.redisClient.get(key);
        if (data) {
          routes.push(JSON.parse(data));
        }
      }
      
      // Sort by request count and return top routes
      return routes
        .sort((a, b) => b.requestCount - a.requestCount)
        .slice(0, limit);
        
    } catch (error) {
      logger.error('Failed to get popular routes', { error });
      return [];
    }
  }

  /**
   * Warm cache for a specific route across providers
   */
  private async warmRouteForProviders(
    route: RoutePopularity, 
    providers: string[]
  ): Promise<void> {
    try {
      // Decode route key to get location data
      const routeData = this.decodeRouteKey(route.routeKey);
      if (!routeData) {
        return;
      }
      
      logger.debug('Warming cache for route', { 
        routeKey: route.routeKey, 
        providers: providers.length 
      });
      
      // Check if any provider data is missing or stale
      const warmingPromises = providers.map(async (provider) => {
        const cacheKey = this.generateProviderKey(provider, route.routeKey);
        const exists = await this.redisClient.exists(cacheKey);
        
        if (!exists) {
          // Mark for warming - in a real implementation, this would trigger
          // actual API calls to refresh the cache
          const warmingKey = `${CacheService.WARMING_PREFIX}${cacheKey}`;
          await this.redisClient.setEx(warmingKey, 300, 'warming'); // 5 min marker
          
          logger.debug('Marked for cache warming', { provider, routeKey: route.routeKey });
        }
      });
      
      await Promise.all(warmingPromises);
      
    } catch (error) {
      logger.error('Failed to warm route for providers', { 
        routeKey: route.routeKey, 
        error 
      });
    }
  }

  /**
   * Decode route key back to location data
   */
  private decodeRouteKey(routeKey: string): any | null {
    try {
      const base64Data = routeKey.replace(CacheService.ROUTE_PREFIX, '');
      const jsonData = Buffer.from(base64Data, 'base64').toString('utf-8');
      return JSON.parse(jsonData);
    } catch (error) {
      logger.warn('Failed to decode route key', { routeKey, error });
      return null;
    }
  }

  /**
   * Invalidate cache entries based on various strategies
   */
  async invalidateCache(strategy: 'time' | 'event' | 'popularity' | 'all'): Promise<number> {
    logger.info('Starting cache invalidation', { strategy });
    
    let deletedCount = 0;
    
    try {
      switch (strategy) {
        case 'time':
          deletedCount = await this.timeBasedInvalidation();
          break;
        case 'event':
          deletedCount = await this.eventBasedInvalidation();
          break;
        case 'popularity':
          deletedCount = await this.popularityBasedInvalidation();
          break;
        case 'all':
          deletedCount = await this.fullCacheInvalidation();
          break;
      }
      
      this.updateMetrics('delete', 0, deletedCount);
      
      logger.info('Cache invalidation completed', { 
        strategy, 
        deletedCount 
      });
      
    } catch (error) {
      logger.error('Cache invalidation failed', { strategy, error });
    }
    
    return deletedCount;
  }

  /**
   * Time-based cache invalidation
   */
  private async timeBasedInvalidation(): Promise<number> {
    // Redis handles TTL automatically, but we can clean up expired popularity data
    const pattern = `${CacheService.POPULARITY_PREFIX}*`;
    const keys = await this.redisClient.keys(pattern);
    
    let deletedCount = 0;
    const maxAge = this.invalidationStrategy.maxAge * 1000; // Convert to milliseconds
    
    for (const key of keys) {
      const data = await this.redisClient.get(key);
      if (data) {
        const popularity = JSON.parse(data) as RoutePopularity;
        const age = Date.now() - new Date(popularity.lastAccessed).getTime();
        
        if (age > maxAge) {
          await this.redisClient.del(key);
          this.popularRoutes.delete(popularity.routeKey);
          deletedCount++;
        }
      }
    }
    
    return deletedCount;
  }

  /**
   * Event-based cache invalidation (e.g., when provider APIs change)
   */
  private async eventBasedInvalidation(): Promise<number> {
    // This would be triggered by external events
    // For now, we'll invalidate all fare cache entries
    const pattern = `${CacheService.FARE_PREFIX}*`;
    const keys = await this.redisClient.keys(pattern);
    
    if (keys.length > 0) {
      await this.redisClient.del(keys);
    }
    
    return keys.length;
  }

  /**
   * Popularity-based cache invalidation (remove unpopular routes)
   */
  private async popularityBasedInvalidation(): Promise<number> {
    const allRoutes = await this.getTopPopularRoutes(1000); // Get all routes
    let deletedCount = 0;
    
    // Remove routes with very low popularity (less than 2 requests in last 24 hours)
    for (const route of allRoutes) {
      if (route.requestCount < 2) {
        const routePattern = `*${route.routeKey}*`;
        const keys = await this.redisClient.keys(routePattern);
        
        if (keys.length > 0) {
          await this.redisClient.del(keys);
          deletedCount += keys.length;
        }
        
        this.popularRoutes.delete(route.routeKey);
      }
    }
    
    return deletedCount;
  }

  /**
   * Full cache invalidation
   */
  private async fullCacheInvalidation(): Promise<number> {
    const patterns = [
      `${CacheService.FARE_PREFIX}*`,
      `${CacheService.ROUTE_PREFIX}*`,
      `${CacheService.POPULARITY_PREFIX}*`,
      `${CacheService.WARMING_PREFIX}*`
    ];
    
    let totalDeleted = 0;
    
    for (const pattern of patterns) {
      const keys = await this.redisClient.keys(pattern);
      if (keys.length > 0) {
        await this.redisClient.del(keys);
        totalDeleted += keys.length;
      }
    }
    
    // Clear local caches
    this.popularRoutes.clear();
    this.warmingInProgress.clear();
    
    return totalDeleted;
  }

  /**
   * Update cache metrics
   */
  private updateMetrics(
    operation: 'hit' | 'miss' | 'set' | 'delete', 
    responseTime: number, 
    count: number = 1
  ): void {
    if (!this.config.metricsEnabled) {
      return;
    }
    
    this.metrics.totalRequests += count;
    
    switch (operation) {
      case 'hit':
        this.metrics.hits += count;
        break;
      case 'miss':
        this.metrics.misses += count;
        break;
      case 'set':
        this.metrics.sets += count;
        break;
      case 'delete':
        this.metrics.deletes += count;
        break;
    }
    
    // Update hit rate
    this.metrics.hitRate = this.metrics.totalRequests > 0 
      ? (this.metrics.hits / this.metrics.totalRequests) * 100 
      : 0;
    
    // Update average response time
    if (responseTime > 0) {
      this.metrics.avgResponseTime = 
        (this.metrics.avgResponseTime + responseTime) / 2;
    }
    
    // Persist metrics periodically (every 100 operations)
    if (this.metrics.totalRequests % 100 === 0) {
      this.persistMetrics();
    }
  }

  /**
   * Persist metrics to Redis
   */
  private async persistMetrics(): Promise<void> {
    try {
      const metricsKey = `${CacheService.METRICS_PREFIX}global`;
      await this.redisClient.setEx(
        metricsKey, 
        86400, // 24 hours
        JSON.stringify(this.metrics)
      );
    } catch (error) {
      logger.warn('Failed to persist metrics', { error });
    }
  }

  /**
   * Get current cache metrics
   */
  getMetrics(): CacheMetrics {
    return { ...this.metrics };
  }

  /**
   * Get cache statistics
   */
  async getCacheStats(): Promise<{
    metrics: CacheMetrics;
    popularRoutes: RoutePopularity[];
    cacheSize: number;
    memoryUsage: string;
  }> {
    try {
      const popularRoutes = await this.getTopPopularRoutes(10);
      const info = await this.redisClient.info('memory');
      const memoryMatch = info.match(/used_memory_human:(.+)/);
      const memoryUsage = memoryMatch ? memoryMatch[1].trim() : 'Unknown';
      
      // Estimate cache size
      const fareKeys = await this.redisClient.keys(`${CacheService.FARE_PREFIX}*`);
      
      return {
        metrics: this.getMetrics(),
        popularRoutes,
        cacheSize: fareKeys.length,
        memoryUsage
      };
    } catch (error) {
      logger.error('Failed to get cache stats', { error });
      throw error;
    }
  }

  /**
   * Compress data for storage (simple implementation)
   */
  private async compressData(data: string): Promise<string> {
    // In a real implementation, you might use zlib or another compression library
    // For now, we'll just return the data as-is
    return data;
  }

  /**
   * Health check for cache service
   */
  async healthCheck(): Promise<boolean> {
    try {
      await this.redisClient.ping();
      return true;
    } catch (error) {
      logger.error('Cache health check failed', { error });
      return false;
    }
  }
}