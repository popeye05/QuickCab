import { CacheService } from './CacheService';
import { ProviderResponse, Location } from '../types';
import { getRedisClient } from '../config/redis';

// Mock Redis client
jest.mock('../config/redis');
const mockRedisClient = {
  get: jest.fn(),
  setEx: jest.fn(),
  del: jest.fn(),
  keys: jest.fn(),
  exists: jest.fn(),
  ping: jest.fn(),
  info: jest.fn()
};

(getRedisClient as jest.Mock).mockReturnValue(mockRedisClient);

describe('CacheService', () => {
  let cacheService: CacheService;
  
  const mockPickupLocation: Location = {
    latitude: 40.7128,
    longitude: -74.0060,
    address: '123 Main St, New York, NY'
  };
  
  const mockDestination: Location = {
    latitude: 40.7589,
    longitude: -73.9851,
    address: '456 Broadway, New York, NY'
  };
  
  const mockProviderResponse: ProviderResponse = {
    provider: 'uber',
    requestId: 'test-123',
    success: true,
    data: {
      vehicleType: 'economy' as any,
      estimatedFare: {
        baseFare: 10,
        currency: 'USD',
        totalEstimate: 15
      },
      estimatedArrival: 300
    },
    timestamp: new Date(),
    responseTime: 1500
  };

  beforeEach(() => {
    jest.clearAllMocks();
    cacheService = new CacheService();
  });

  describe('getCachedFare', () => {
    it('should return cached fare when available', async () => {
      const cachedData = JSON.stringify(mockProviderResponse);
      mockRedisClient.get.mockResolvedValue(cachedData);

      const result = await cacheService.getCachedFare(
        'uber',
        mockPickupLocation,
        mockDestination,
        'economy'
      );

      expect(result).toBeDefined();
      expect(result?.provider).toBe('uber');
      expect(result?.success).toBe(true);
      expect(mockRedisClient.get).toHaveBeenCalled();
    });

    it('should return null when cache miss', async () => {
      mockRedisClient.get.mockResolvedValue(null);

      const result = await cacheService.getCachedFare(
        'uber',
        mockPickupLocation,
        mockDestination,
        'economy'
      );

      expect(result).toBeNull();
      expect(mockRedisClient.get).toHaveBeenCalled();
    });

    it('should handle Redis errors gracefully', async () => {
      mockRedisClient.get.mockRejectedValue(new Error('Redis connection failed'));

      const result = await cacheService.getCachedFare(
        'uber',
        mockPickupLocation,
        mockDestination,
        'economy'
      );

      expect(result).toBeNull();
    });
  });

  describe('cacheFare', () => {
    it('should cache fare response successfully', async () => {
      mockRedisClient.setEx.mockResolvedValue('OK');
      mockRedisClient.get.mockResolvedValue(null); // No existing popularity data

      await cacheService.cacheFare(
        'uber',
        mockPickupLocation,
        mockDestination,
        mockProviderResponse,
        'economy'
      );

      expect(mockRedisClient.setEx).toHaveBeenCalledTimes(2); // One for fare, one for popularity
    });

    it('should handle caching errors gracefully', async () => {
      mockRedisClient.setEx.mockRejectedValue(new Error('Redis write failed'));

      // Should not throw
      await expect(cacheService.cacheFare(
        'uber',
        mockPickupLocation,
        mockDestination,
        mockProviderResponse,
        'economy'
      )).resolves.not.toThrow();
    });
  });

  describe('warmPopularRoutes', () => {
    it('should warm cache for popular routes', async () => {
      const mockPopularityData = JSON.stringify({
        routeKey: 'test-route',
        requestCount: 15,
        lastAccessed: new Date(),
        avgResponseTime: 1200,
        providers: ['uber', 'ola']
      });

      mockRedisClient.keys.mockResolvedValue(['popularity:test-route']);
      mockRedisClient.get.mockResolvedValue(mockPopularityData);
      mockRedisClient.exists.mockResolvedValue(0); // Cache miss
      mockRedisClient.setEx.mockResolvedValue('OK');

      await cacheService.warmPopularRoutes(['uber', 'ola']);

      expect(mockRedisClient.keys).toHaveBeenCalled();
      expect(mockRedisClient.get).toHaveBeenCalled();
    });
  });

  describe('invalidateCache', () => {
    it('should invalidate cache with time strategy', async () => {
      mockRedisClient.keys.mockResolvedValue(['popularity:route1', 'popularity:route2']);
      mockRedisClient.get.mockResolvedValue(JSON.stringify({
        routeKey: 'route1',
        requestCount: 5,
        lastAccessed: new Date(Date.now() - 7200000), // 2 hours ago
        avgResponseTime: 1000,
        providers: ['uber']
      }));
      mockRedisClient.del.mockResolvedValue(1);

      const deletedCount = await cacheService.invalidateCache('time');

      expect(deletedCount).toBeGreaterThanOrEqual(0);
      expect(mockRedisClient.keys).toHaveBeenCalled();
    });

    it('should invalidate all cache entries', async () => {
      mockRedisClient.keys.mockResolvedValue(['fare:uber:route1', 'popularity:route1']);
      mockRedisClient.del.mockResolvedValue(2);

      const deletedCount = await cacheService.invalidateCache('all');

      expect(deletedCount).toBeGreaterThanOrEqual(0);
      expect(mockRedisClient.keys).toHaveBeenCalledTimes(4); // Called for each pattern
    });
  });

  describe('getCacheStats', () => {
    it('should return cache statistics', async () => {
      mockRedisClient.keys.mockResolvedValue(['fare:uber:route1']);
      mockRedisClient.info.mockResolvedValue('used_memory_human:10.5M\n');
      mockRedisClient.get.mockResolvedValue(null);

      const stats = await cacheService.getCacheStats();

      expect(stats).toBeDefined();
      expect(stats.cacheSize).toBe(1);
      expect(stats.memoryUsage).toBe('10.5M');
      expect(stats.metrics).toBeDefined();
    });
  });

  describe('healthCheck', () => {
    it('should return true when Redis is healthy', async () => {
      mockRedisClient.ping.mockResolvedValue('PONG');

      const isHealthy = await cacheService.healthCheck();

      expect(isHealthy).toBe(true);
      expect(mockRedisClient.ping).toHaveBeenCalled();
    });

    it('should return false when Redis is unhealthy', async () => {
      mockRedisClient.ping.mockRejectedValue(new Error('Connection failed'));

      const isHealthy = await cacheService.healthCheck();

      expect(isHealthy).toBe(false);
    });
  });
});