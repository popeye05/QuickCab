import { FareAggregatorService } from './FareAggregatorService';
import { RideRequest, ProviderResponse, VehicleType, RequestStatus } from '../types';
import { getRedisClient } from '../config/redis';
import { UberAdapter } from './providers/UberAdapter';
import { OlaAdapter } from './providers/OlaAdapter';
import { RapidoAdapter } from './providers/RapidoAdapter';

// Mock dependencies
jest.mock('../config/redis');
jest.mock('./providers/UberAdapter');
jest.mock('./providers/OlaAdapter');
jest.mock('./providers/RapidoAdapter');
jest.mock('../utils/logger');

// Mock the provider classes
const MockUberAdapter = jest.fn();
const MockOlaAdapter = jest.fn();
const MockRapidoAdapter = jest.fn();

const mockRedisClient = {
  get: jest.fn(),
  setEx: jest.fn(),
  connect: jest.fn(),
  quit: jest.fn(),
};

const mockUberAdapter = {
  checkAvailability: jest.fn(),
  getFareEstimate: jest.fn(),
  generateDeepLink: jest.fn(),
  getConfig: jest.fn(),
  getProviderName: jest.fn().mockReturnValue('uber'),
};

const mockOlaAdapter = {
  checkAvailability: jest.fn(),
  getFareEstimate: jest.fn(),
  generateDeepLink: jest.fn(),
  getConfig: jest.fn(),
  getProviderName: jest.fn().mockReturnValue('ola'),
};

const mockRapidoAdapter = {
  checkAvailability: jest.fn(),
  getFareEstimate: jest.fn(),
  generateDeepLink: jest.fn(),
  getConfig: jest.fn(),
  getProviderName: jest.fn().mockReturnValue('rapido'),
};

describe('FareAggregatorService', () => {
  let service: FareAggregatorService;
  let mockRequest: RideRequest;

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Setup Redis mock
    (getRedisClient as jest.Mock).mockReturnValue(mockRedisClient);
    
    // Setup provider mocks
    MockUberAdapter.mockImplementation(() => mockUberAdapter);
    MockOlaAdapter.mockImplementation(() => mockOlaAdapter);
    MockRapidoAdapter.mockImplementation(() => mockRapidoAdapter);
    
    // Mock the actual imports
    (UberAdapter as unknown as jest.Mock).mockImplementation(() => mockUberAdapter);
    (OlaAdapter as unknown as jest.Mock).mockImplementation(() => mockOlaAdapter);
    (RapidoAdapter as unknown as jest.Mock).mockImplementation(() => mockRapidoAdapter);
    
    // Create service instance
    service = new FareAggregatorService({
      timeout: 5000,
      providerTimeout: 3000,
      cacheExpirationSeconds: 300,
    });

    // Setup mock request
    mockRequest = {
      requestId: 'test-request-123',
      userId: 'user-123',
      pickupLocation: {
        latitude: 12.9716,
        longitude: 77.5946,
        address: 'Bangalore, India',
      },
      destination: {
        latitude: 12.2958,
        longitude: 76.6394,
        address: 'Mysore, India',
      },
      requestedTime: new Date(),
      vehicleType: VehicleType.ECONOMY,
      preferences: {
        preferredProviders: ['uber', 'ola'],
        defaultSortCriteria: 'price' as any,
        maxWaitTime: 300,
        priceRange: { min: 0, max: 1000 },
        vehicleTypePreferences: [VehicleType.ECONOMY],
      },
      status: RequestStatus.PENDING,
    };
  });

  describe('Constructor and Initialization', () => {
    it('should initialize with default configuration', () => {
      const defaultService = new FareAggregatorService();
      expect(defaultService.getConfiguredProviders()).toEqual(['uber', 'ola', 'rapido']);
    });

    it('should initialize with custom configuration', () => {
      const customConfig = {
        timeout: 8000,
        providerTimeout: 6000,
        cacheExpirationSeconds: 600,
      };
      
      const customService = new FareAggregatorService(customConfig);
      expect(customService.getConfiguredProviders()).toEqual(['uber', 'ola', 'rapido']);
    });

    it('should throw error if provider initialization fails', () => {
      // Mock UberAdapter to throw during construction
      (UberAdapter as unknown as jest.Mock).mockImplementation(() => {
        throw new Error('Provider initialization failed');
      });
      
      expect(() => new FareAggregatorService()).toThrow('Provider initialization failed');
    });
  });

  describe('aggregateFares', () => {
    beforeEach(() => {
      // Setup default provider responses
      mockUberAdapter.checkAvailability.mockResolvedValue(true);
      mockOlaAdapter.checkAvailability.mockResolvedValue(true);
      mockRapidoAdapter.checkAvailability.mockResolvedValue(true);
      
      mockRedisClient.get.mockResolvedValue(null); // No cache hits by default
      mockRedisClient.setEx.mockResolvedValue('OK');
    });

    it('should successfully aggregate fares from all providers', async () => {
      // Setup successful responses
      const uberResponse: ProviderResponse = {
        provider: 'uber',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 100,
            currency: 'INR',
            totalEstimate: 120,
          },
          estimatedArrival: 300,
        },
        timestamp: new Date(),
        responseTime: 1500,
      };

      const olaResponse: ProviderResponse = {
        provider: 'ola',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 90,
            currency: 'INR',
            totalEstimate: 110,
          },
          estimatedArrival: 250,
        },
        timestamp: new Date(),
        responseTime: 1200,
      };

      const rapidoResponse: ProviderResponse = {
        provider: 'rapido',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.BIKE,
          estimatedFare: {
            baseFare: 50,
            currency: 'INR',
            totalEstimate: 60,
          },
          estimatedArrival: 180,
        },
        timestamp: new Date(),
        responseTime: 800,
      };

      mockUberAdapter.getFareEstimate.mockResolvedValue(uberResponse);
      mockOlaAdapter.getFareEstimate.mockResolvedValue(olaResponse);
      mockRapidoAdapter.getFareEstimate.mockResolvedValue(rapidoResponse);

      const result = await service.aggregateFares(mockRequest);

      expect(result.requestId).toBe(mockRequest.requestId);
      expect(result.responses).toHaveLength(3);
      expect(result.successfulProviders).toEqual(['uber', 'ola', 'rapido']);
      expect(result.failedProviders).toHaveLength(0);
      expect(result.cacheHits).toBe(0);
      expect(result.cacheMisses).toBe(3);
      expect(result.totalResponseTime).toBeGreaterThanOrEqual(0);
    });

    it('should handle provider failures gracefully', async () => {
      // Setup mixed responses - some success, some failure
      const uberResponse: ProviderResponse = {
        provider: 'uber',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 100,
            currency: 'INR',
            totalEstimate: 120,
          },
          estimatedArrival: 300,
        },
        timestamp: new Date(),
        responseTime: 1500,
      };

      mockUberAdapter.getFareEstimate.mockResolvedValue(uberResponse);
      mockOlaAdapter.checkAvailability.mockResolvedValue(false); // Ola unavailable
      mockRapidoAdapter.getFareEstimate.mockRejectedValue(new Error('API Error'));

      const result = await service.aggregateFares(mockRequest);

      expect(result.responses).toHaveLength(3);
      expect(result.successfulProviders).toEqual(['uber']);
      expect(result.failedProviders).toEqual(['ola', 'rapido']);
    });

    it('should utilize cache when available', async () => {
      // Setup cached response for Uber
      const cachedUberResponse: ProviderResponse = {
        provider: 'uber',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 100,
            currency: 'INR',
            totalEstimate: 120,
          },
          estimatedArrival: 300,
        },
        timestamp: new Date(Date.now() - 60000), // 1 minute ago
        responseTime: 1500,
      };

      mockRedisClient.get.mockImplementation((key: string) => {
        if (key.includes('uber')) {
          return Promise.resolve(JSON.stringify(cachedUberResponse));
        }
        return Promise.resolve(null);
      });

      // Setup fresh responses for other providers
      const olaResponse: ProviderResponse = {
        provider: 'ola',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 90,
            currency: 'INR',
            totalEstimate: 110,
          },
          estimatedArrival: 250,
        },
        timestamp: new Date(),
        responseTime: 1200,
      };

      const rapidoResponse: ProviderResponse = {
        provider: 'rapido',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.BIKE,
          estimatedFare: {
            baseFare: 50,
            currency: 'INR',
            totalEstimate: 60,
          },
          estimatedArrival: 180,
        },
        timestamp: new Date(),
        responseTime: 800,
      };

      mockOlaAdapter.getFareEstimate.mockResolvedValue(olaResponse);
      mockRapidoAdapter.getFareEstimate.mockResolvedValue(rapidoResponse);

      const result = await service.aggregateFares(mockRequest);

      expect(result.responses).toHaveLength(3);
      expect(result.cacheHits).toBe(1); // Uber from cache
      expect(result.cacheMisses).toBe(2); // Ola and Rapido fresh calls
      expect(mockUberAdapter.getFareEstimate).not.toHaveBeenCalled(); // Should not call Uber API
      expect(mockOlaAdapter.getFareEstimate).toHaveBeenCalled(); // Should call Ola API
    });

    it('should handle timeout scenarios', async () => {
      // Create service with very short timeout
      const shortTimeoutService = new FareAggregatorService({
        timeout: 100,
        providerTimeout: 50,
      });

      // Setup slow provider responses
      mockUberAdapter.getFareEstimate.mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 200))
      );
      mockOlaAdapter.getFareEstimate.mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 200))
      );
      mockRapidoAdapter.getFareEstimate.mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 200))
      );

      const result = await shortTimeoutService.aggregateFares(mockRequest);

      expect(result.responses).toHaveLength(3);
      expect(result.failedProviders).toEqual(['uber', 'ola', 'rapido']);
      expect(result.responses.every(r => !r.success)).toBe(true);
    });

    it('should validate request data', async () => {
      const invalidRequest = {
        ...mockRequest,
        pickupLocation: {
          latitude: 0,
          longitude: 0,
          address: '',
        },
      };

      await expect(service.aggregateFares(invalidRequest))
        .rejects.toThrow('Valid pickup location coordinates are required');
    });

    it('should handle Redis cache failures gracefully', async () => {
      // Setup Redis to fail
      mockRedisClient.get.mockRejectedValue(new Error('Redis connection failed'));
      mockRedisClient.setEx.mockRejectedValue(new Error('Redis connection failed'));

      // Setup successful provider responses
      const successResponse: ProviderResponse = {
        provider: 'uber',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 100,
            currency: 'INR',
            totalEstimate: 120,
          },
          estimatedArrival: 300,
        },
        timestamp: new Date(),
        responseTime: 1500,
      };

      mockUberAdapter.getFareEstimate.mockResolvedValue(successResponse);
      mockOlaAdapter.getFareEstimate.mockResolvedValue({
        ...successResponse,
        provider: 'ola'
      });
      mockRapidoAdapter.getFareEstimate.mockResolvedValue({
        ...successResponse,
        provider: 'rapido'
      });

      // Should still work despite Redis failures
      const result = await service.aggregateFares(mockRequest);

      expect(result.responses).toHaveLength(3);
      expect(result.successfulProviders).toEqual(['uber', 'ola', 'rapido']);
      expect(result.cacheHits).toBe(0); // No cache due to Redis failure
    });
  });

  describe('Provider Management', () => {
    it('should return list of configured providers', () => {
      const providers = service.getConfiguredProviders();
      expect(providers).toEqual(['uber', 'ola', 'rapido']);
    });

    it('should return specific provider adapter', () => {
      const uberProvider = service.getProvider('uber');
      expect(uberProvider).toBeDefined();
      expect(uberProvider?.getProviderName()).toBe('uber');
    });

    it('should return undefined for non-existent provider', () => {
      const nonExistentProvider = service.getProvider('nonexistent');
      expect(nonExistentProvider).toBeUndefined();
    });
  });

  describe('Configuration Management', () => {
    it('should update configuration', () => {
      const newConfig = {
        timeout: 15000,
        cacheExpirationSeconds: 600,
      };

      service.updateConfig(newConfig);
      
      // Configuration update should be reflected in behavior
      // This is tested indirectly through timeout behavior
      expect(() => service.updateConfig(newConfig)).not.toThrow();
    });
  });

  describe('Health Check', () => {
    it('should return health status for all providers', async () => {
      mockUberAdapter.checkAvailability.mockResolvedValue(true);
      mockOlaAdapter.checkAvailability.mockResolvedValue(false);
      mockRapidoAdapter.checkAvailability.mockResolvedValue(true);

      const healthStatus = await service.healthCheck();

      expect(healthStatus).toEqual({
        uber: true,
        ola: false,
        rapido: true,
      });
    });

    it('should handle provider health check failures', async () => {
      mockUberAdapter.checkAvailability.mockResolvedValue(true);
      mockOlaAdapter.checkAvailability.mockRejectedValue(new Error('Connection failed'));
      mockRapidoAdapter.checkAvailability.mockResolvedValue(true);

      const healthStatus = await service.healthCheck();

      expect(healthStatus).toEqual({
        uber: true,
        ola: false,
        rapido: true,
      });
    });
  });

  describe('Error Handling', () => {
    it('should handle missing request ID', async () => {
      const invalidRequest = {
        ...mockRequest,
        requestId: '',
      };

      await expect(service.aggregateFares(invalidRequest))
        .rejects.toThrow('Request ID is required');
    });

    it('should handle missing user ID', async () => {
      const invalidRequest = {
        ...mockRequest,
        userId: '',
      };

      await expect(service.aggregateFares(invalidRequest))
        .rejects.toThrow('User ID is required');
    });

    it('should handle invalid destination coordinates', async () => {
      const invalidRequest = {
        ...mockRequest,
        destination: {
          latitude: 0,
          longitude: 0,
          address: '',
        },
      };

      await expect(service.aggregateFares(invalidRequest))
        .rejects.toThrow('Valid destination coordinates are required');
    });
  });

  describe('Retry Logic', () => {
    it('should retry failed requests up to configured limit', async () => {
      // Setup provider to fail initially, then succeed
      let uberCallCount = 0;
      mockUberAdapter.getFareEstimate.mockImplementation(() => {
        uberCallCount++;
        if (uberCallCount === 1) {
          return Promise.reject(new Error('Temporary failure'));
        }
        return Promise.resolve({
          provider: 'uber',
          requestId: mockRequest.requestId,
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: {
              baseFare: 100,
              currency: 'INR',
              totalEstimate: 120,
            },
            estimatedArrival: 300,
          },
          timestamp: new Date(),
          responseTime: 1500,
        });
      });

      // Setup other providers to succeed immediately
      mockOlaAdapter.getFareEstimate.mockResolvedValue({
        provider: 'ola',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 90,
            currency: 'INR',
            totalEstimate: 110,
          },
          estimatedArrival: 250,
        },
        timestamp: new Date(),
        responseTime: 1200,
      });

      mockRapidoAdapter.getFareEstimate.mockResolvedValue({
        provider: 'rapido',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.BIKE,
          estimatedFare: {
            baseFare: 50,
            currency: 'INR',
            totalEstimate: 60,
          },
          estimatedArrival: 180,
        },
        timestamp: new Date(),
        responseTime: 800,
      });

      const result = await service.aggregateFares(mockRequest);

      expect(result.successfulProviders).toContain('uber');
      expect(mockUberAdapter.getFareEstimate).toHaveBeenCalledTimes(2); // Initial + 1 retry
    });

    it('should not retry on non-retryable errors', async () => {
      mockUberAdapter.getFareEstimate.mockRejectedValue(new Error('Authentication failed'));
      mockOlaAdapter.getFareEstimate.mockResolvedValue({
        provider: 'ola',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 90,
            currency: 'INR',
            totalEstimate: 110,
          },
          estimatedArrival: 250,
        },
        timestamp: new Date(),
        responseTime: 1200,
      });
      mockRapidoAdapter.getFareEstimate.mockResolvedValue({
        provider: 'rapido',
        requestId: mockRequest.requestId,
        success: true,
        data: {
          vehicleType: VehicleType.BIKE,
          estimatedFare: {
            baseFare: 50,
            currency: 'INR',
            totalEstimate: 60,
          },
          estimatedArrival: 180,
        },
        timestamp: new Date(),
        responseTime: 800,
      });

      const result = await service.aggregateFares(mockRequest);

      expect(result.failedProviders).toContain('uber');
      expect(mockUberAdapter.getFareEstimate).toHaveBeenCalledTimes(1); // No retries for auth failure
    });
  });
});