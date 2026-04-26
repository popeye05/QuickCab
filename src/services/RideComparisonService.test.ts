import { RideComparisonService } from './RideComparisonService';
import { FareAggregatorService } from './FareAggregatorService';
import { ComparisonEngine } from './ComparisonEngine';
import { getRedisClient } from '../config/redis';
import { 
  RequestStatus, 
  VehicleType, 
  SortCriteria, 
  NormalizedRide,
  ProviderResponse 
} from '../types';

// Mock dependencies
jest.mock('./FareAggregatorService');
jest.mock('./ComparisonEngine');
jest.mock('../config/redis');

const MockedFareAggregatorService = FareAggregatorService as jest.MockedClass<typeof FareAggregatorService>;
const MockedComparisonEngine = ComparisonEngine as jest.MockedClass<typeof ComparisonEngine>;
const mockedGetRedisClient = getRedisClient as jest.MockedFunction<typeof getRedisClient>;

describe('RideComparisonService', () => {
  let service: RideComparisonService;
  let mockFareAggregator: jest.Mocked<FareAggregatorService>;
  let mockComparisonEngine: jest.Mocked<ComparisonEngine>;
  let mockRedisClient: any;

  beforeEach(() => {
    // Reset all mocks
    jest.clearAllMocks();

    // Mock Redis client
    mockRedisClient = {
      setEx: jest.fn().mockResolvedValue('OK'),
      get: jest.fn().mockResolvedValue(null),
      del: jest.fn().mockResolvedValue(1)
    };
    mockedGetRedisClient.mockReturnValue(mockRedisClient);

    // Mock FareAggregatorService
    mockFareAggregator = {
      aggregateFares: jest.fn(),
      healthCheck: jest.fn().mockResolvedValue({ uber: true, ola: true })
    } as any;
    MockedFareAggregatorService.mockImplementation(() => mockFareAggregator);

    // Mock ComparisonEngine
    mockComparisonEngine = {
      normalizeData: jest.fn(),
      filterResults: jest.fn(),
      sortResults: jest.fn(),
      calculateSavings: jest.fn(),
      healthCheck: jest.fn().mockResolvedValue({ status: 'healthy' })
    } as any;
    MockedComparisonEngine.mockImplementation(() => mockComparisonEngine);

    // Create service instance
    service = new RideComparisonService();
  });

  describe('initiateComparison', () => {
    const validPickup = {
      latitude: 40.7128,
      longitude: -74.0060,
      address: '123 Main St, New York, NY'
    };

    const validDestination = {
      latitude: 40.7589,
      longitude: -73.9851,
      address: '456 Broadway, New York, NY'
    };

    it('should initiate comparison successfully', async () => {
      const result = await service.initiateComparison(
        'user-123',
        validPickup,
        validDestination,
        VehicleType.ECONOMY
      );

      expect(result.status).toBe(RequestStatus.PENDING);
      expect(result.requestId).toBeDefined();
      expect(typeof result.requestId).toBe('string');

      // Verify Redis storage was called
      expect(mockRedisClient.setEx).toHaveBeenCalled();
      const setExCall = mockRedisClient.setEx.mock.calls[0];
      expect(setExCall[0]).toMatch(/^comparison:/);
      expect(setExCall[1]).toBe(3600); // TTL
      
      const storedData = JSON.parse(setExCall[2]);
      expect(storedData.userId).toBe('user-123');
      expect(storedData.status).toBe(RequestStatus.PENDING);
      expect(storedData.pickupLocation).toEqual(validPickup);
      expect(storedData.destination).toEqual(validDestination);
      expect(storedData.vehicleType).toBe(VehicleType.ECONOMY);
    });

    it('should use default preferences when none provided', async () => {
      const result = await service.initiateComparison(
        'user-123',
        validPickup,
        validDestination
      );

      expect(result.status).toBe(RequestStatus.PENDING);
      
      const setExCall = mockRedisClient.setEx.mock.calls[0];
      const storedData = JSON.parse(setExCall[2]);
      
      expect(storedData.preferences).toBeDefined();
      expect(storedData.preferences.defaultSortCriteria).toBe(SortCriteria.PRICE);
      expect(storedData.preferences.preferredProviders).toEqual(['uber', 'ola', 'rapido']);
      expect(storedData.preferences.maxWaitTime).toBe(900);
    });

    it('should merge provided preferences with defaults', async () => {
      const customPreferences = {
        defaultSortCriteria: SortCriteria.TIME,
        preferredProviders: ['uber']
      };

      const result = await service.initiateComparison(
        'user-123',
        validPickup,
        validDestination,
        VehicleType.PREMIUM,
        customPreferences
      );

      expect(result.status).toBe(RequestStatus.PENDING);
      
      const setExCall = mockRedisClient.setEx.mock.calls[0];
      const storedData = JSON.parse(setExCall[2]);
      
      expect(storedData.preferences.defaultSortCriteria).toBe(SortCriteria.TIME);
      expect(storedData.preferences.preferredProviders).toEqual(['uber']);
      expect(storedData.preferences.maxWaitTime).toBe(900); // Default value
    });

    it('should handle Redis storage errors', async () => {
      mockRedisClient.setEx.mockRejectedValue(new Error('Redis connection failed'));

      await expect(
        service.initiateComparison('user-123', validPickup, validDestination)
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('getComparisonStatus', () => {
    const validRequestId = '550e8400-e29b-41d4-a716-446655440000';

    it('should return comparison request when found', async () => {
      const mockRequestData = {
        requestId: validRequestId,
        userId: 'user-123',
        status: RequestStatus.PENDING,
        pickupLocation: {
          latitude: 40.7128,
          longitude: -74.0060,
          address: '123 Main St'
        },
        destination: {
          latitude: 40.7589,
          longitude: -73.9851,
          address: '456 Broadway'
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        }
      };

      mockRedisClient.get.mockResolvedValue(JSON.stringify(mockRequestData));

      const result = await service.getComparisonStatus(validRequestId);

      expect(result).toBeDefined();
      expect(result!.requestId).toBe(validRequestId);
      expect(result!.status).toBe(RequestStatus.PENDING);
      expect(result!.createdAt).toBeInstanceOf(Date);
      expect(result!.updatedAt).toBeInstanceOf(Date);

      expect(mockRedisClient.get).toHaveBeenCalledWith(`comparison:${validRequestId}`);
    });

    it('should return null when request not found', async () => {
      mockRedisClient.get.mockResolvedValue(null);

      const result = await service.getComparisonStatus(validRequestId);

      expect(result).toBeNull();
    });

    it('should return null for expired requests', async () => {
      const expiredDate = new Date(Date.now() - 4000 * 1000); // 4000 seconds ago (> 1 hour)
      const mockRequestData = {
        requestId: validRequestId,
        userId: 'user-123',
        status: RequestStatus.PENDING,
        pickupLocation: { latitude: 40.7128, longitude: -74.0060, address: '123 Main St' },
        destination: { latitude: 40.7589, longitude: -73.9851, address: '456 Broadway' },
        createdAt: expiredDate.toISOString(),
        updatedAt: expiredDate.toISOString(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        }
      };

      mockRedisClient.get.mockResolvedValue(JSON.stringify(mockRequestData));

      const result = await service.getComparisonStatus(validRequestId);

      expect(result).toBeNull();
      expect(mockRedisClient.del).toHaveBeenCalledWith(`comparison:${validRequestId}`);
    });

    it('should handle malformed JSON in Redis', async () => {
      mockRedisClient.get.mockResolvedValue('invalid-json');

      const result = await service.getComparisonStatus(validRequestId);

      expect(result).toBeNull();
    });

    it('should handle Redis errors', async () => {
      mockRedisClient.get.mockRejectedValue(new Error('Redis connection failed'));

      await expect(
        service.getComparisonStatus(validRequestId)
      ).rejects.toThrow('Redis connection failed');
    });
  });

  describe('getPriceUpdates', () => {
    const validRequestId = '550e8400-e29b-41d4-a716-446655440000';

    it('should return price updates when available', async () => {
      const mockUpdates = [
        {
          requestId: validRequestId,
          provider: 'uber',
          oldPrice: 25.00,
          newPrice: 30.00,
          timestamp: new Date().toISOString(),
          changePercentage: 20.00
        }
      ];

      mockRedisClient.get.mockResolvedValue(JSON.stringify(mockUpdates));

      const result = await service.getPriceUpdates(validRequestId);

      expect(result).toHaveLength(1);
      expect(result[0].provider).toBe('uber');
      expect(result[0].changePercentage).toBe(20.00);
      expect(result[0].timestamp).toBeInstanceOf(Date);

      expect(mockRedisClient.get).toHaveBeenCalledWith(`price_updates:${validRequestId}`);
    });

    it('should return empty array when no updates found', async () => {
      mockRedisClient.get.mockResolvedValue(null);

      const result = await service.getPriceUpdates(validRequestId);

      expect(result).toEqual([]);
    });

    it('should handle malformed JSON gracefully', async () => {
      mockRedisClient.get.mockResolvedValue('invalid-json');

      const result = await service.getPriceUpdates(validRequestId);

      expect(result).toEqual([]);
    });
  });

  describe('healthCheck', () => {
    it('should return health status for all services', async () => {
      const result = await service.healthCheck();

      expect(result.status).toBe('healthy');
      expect(result.services.fareAggregator).toBe(true);
      expect(result.services.comparisonEngine).toBe(true);
      expect(result.services.redis).toBe(true);

      expect(mockFareAggregator.healthCheck).toHaveBeenCalled();
      expect(mockComparisonEngine.healthCheck).toHaveBeenCalled();
    });

    it('should handle service health check failures', async () => {
      mockFareAggregator.healthCheck.mockResolvedValue({
        providers: {},
        cache: false,
        // performanceMonitoring: false // Temporarily disabled
      });

      const result = await service.healthCheck();

      expect(result.status).toBe('healthy');
      expect(result.services.fareAggregator).toBe(false);
    });
  });

  describe('async processing', () => {
    it('should process comparison asynchronously', async () => {
      // Mock successful aggregation
      const mockAggregationResult = {
        requestId: 'test-123',
        responses: [
          {
            provider: 'uber',
            requestId: 'test-123',
            success: true,
            data: {
              vehicleType: VehicleType.ECONOMY,
              estimatedFare: {
                baseFare: 20,
                currency: 'USD',
                totalEstimate: 25,
                fareBreakdown: []
              },
              estimatedArrival: 300
            },
            timestamp: new Date(),
            responseTime: 1000
          } as ProviderResponse
        ],
        successfulProviders: ['uber'],
        failedProviders: [],
        totalResponseTime: 1000,
        cacheHits: 0,
        cacheMisses: 1
      };

      const mockNormalizedRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 25,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.9,
          deepLink: 'uber://book',
          originalResponse: mockAggregationResult.responses[0]
        }
      ];

      const mockSavings = {
        totalSavings: 0,
        percentageSavings: 0,
        cheapestOption: mockNormalizedRides[0],
        mostExpensiveOption: mockNormalizedRides[0]
      };

      mockFareAggregator.aggregateFares.mockResolvedValue(mockAggregationResult);
      mockComparisonEngine.normalizeData.mockResolvedValue(mockNormalizedRides);
      mockComparisonEngine.filterResults.mockReturnValue(mockNormalizedRides);
      mockComparisonEngine.sortResults.mockReturnValue(mockNormalizedRides);
      mockComparisonEngine.calculateSavings.mockReturnValue(mockSavings);

      // Initiate comparison
      const result = await service.initiateComparison(
        'user-123',
        { latitude: 40.7128, longitude: -74.0060, address: '123 Main St' },
        { latitude: 40.7589, longitude: -73.9851, address: '456 Broadway' }
      );

      expect(result.status).toBe(RequestStatus.PENDING);

      // Wait a bit for async processing to start
      await new Promise(resolve => setTimeout(resolve, 100));

      // Verify that the aggregation was called
      expect(mockFareAggregator.aggregateFares).toHaveBeenCalled();
    });

    it('should handle processing errors gracefully', async () => {
      mockFareAggregator.aggregateFares.mockRejectedValue(new Error('All providers failed'));

      // Initiate comparison
      const result = await service.initiateComparison(
        'user-123',
        { latitude: 40.7128, longitude: -74.0060, address: '123 Main St' },
        { latitude: 40.7589, longitude: -73.9851, address: '456 Broadway' }
      );

      expect(result.status).toBe(RequestStatus.PENDING);

      // Wait for async processing to complete
      await new Promise(resolve => setTimeout(resolve, 100));

      // The error should be handled internally and not propagate
      expect(mockFareAggregator.aggregateFares).toHaveBeenCalled();
    });
  });

  describe('price change detection', () => {
    it('should detect significant price changes', async () => {
      const originalRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 20.00,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.9,
          deepLink: 'uber://book',
          originalResponse: {} as any
        }
      ];

      const freshRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 25.00, // 25% increase
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.9,
          deepLink: 'uber://book',
          originalResponse: {} as any
        }
      ];

      // Use reflection to access private method for testing
      const detectPriceChanges = (service as any).detectPriceChanges.bind(service);
      const changes = detectPriceChanges(originalRides, freshRides);

      expect(changes).toHaveLength(1);
      expect(changes[0].provider).toBe('uber');
      expect(changes[0].oldPrice).toBe(20.00);
      expect(changes[0].newPrice).toBe(25.00);
      expect(changes[0].changePercentage).toBe(25.00);
    });

    it('should ignore small price changes', async () => {
      const originalRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 20.00,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.9,
          deepLink: 'uber://book',
          originalResponse: {} as any
        }
      ];

      const freshRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 20.50, // 2.5% increase (below 5% threshold)
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.9,
          deepLink: 'uber://book',
          originalResponse: {} as any
        }
      ];

      const detectPriceChanges = (service as any).detectPriceChanges.bind(service);
      const changes = detectPriceChanges(originalRides, freshRides);

      expect(changes).toHaveLength(0);
    });
  });
});