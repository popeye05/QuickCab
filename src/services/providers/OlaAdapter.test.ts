import { OlaAdapter } from './OlaAdapter';
import { ProviderConfigService } from './ProviderConfigService';
import { RideRequest, VehicleType, RequestStatus } from '../../types';
import { logger } from '../../utils/logger';

// Mock dependencies
jest.mock('./ProviderConfigService');
jest.mock('../../utils/logger');

// Mock fetch globally
global.fetch = jest.fn();

describe('OlaAdapter', () => {
  let olaAdapter: OlaAdapter;
  let mockConfigService: jest.Mocked<ProviderConfigService>;

  const mockConfig = {
    name: 'ola',
    baseUrl: 'https://devapi.olacabs.com/v1',
    apiKey: 'test-api-key',
    timeout: 10000,
    retryAttempts: 3,
    enabled: true
  };

  const mockCredentials = {
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret'
  };

  const mockRateLimitConfig = {
    requestsPerMinute: 60,
    requestsPerHour: 500,
    burstLimit: 8
  };

  const mockCircuitBreakerConfig = {
    failureThreshold: 5,
    resetTimeout: 60000,
    monitoringPeriod: 10000
  };

  const mockRideRequest: RideRequest = {
    requestId: 'test-request-123',
    userId: 'user-123',
    pickupLocation: {
      latitude: 12.9716,
      longitude: 77.5946,
      address: 'Bangalore, Karnataka, India'
    },
    destination: {
      latitude: 12.2958,
      longitude: 76.6394,
      address: 'Mysore, Karnataka, India'
    },
    requestedTime: new Date(),
    vehicleType: VehicleType.ECONOMY,
    preferences: {
      preferredProviders: ['ola'],
      defaultSortCriteria: 'price' as any,
      maxWaitTime: 300,
      priceRange: { min: 0, max: 1000 },
      vehicleTypePreferences: [VehicleType.ECONOMY]
    },
    status: RequestStatus.PENDING
  };

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Mock ProviderConfigService
    mockConfigService = {
      getInstance: jest.fn().mockReturnThis(),
      getProviderConfig: jest.fn().mockReturnValue(mockConfig),
      getProviderCredentials: jest.fn().mockReturnValue(mockCredentials),
      getRateLimitConfig: jest.fn().mockReturnValue(mockRateLimitConfig),
      getCircuitBreakerConfig: jest.fn().mockReturnValue(mockCircuitBreakerConfig)
    } as any;

    (ProviderConfigService.getInstance as jest.Mock).mockReturnValue(mockConfigService);
    
    olaAdapter = new OlaAdapter();
  });

  describe('constructor', () => {
    it('should initialize with correct configuration', () => {
      expect(mockConfigService.getProviderConfig).toHaveBeenCalledWith('ola');
      expect(mockConfigService.getProviderCredentials).toHaveBeenCalledWith('ola');
      expect(mockConfigService.getRateLimitConfig).toHaveBeenCalledWith('ola');
      expect(mockConfigService.getCircuitBreakerConfig).toHaveBeenCalledWith('ola');
    });

    it('should throw error if configuration is missing', () => {
      mockConfigService.getProviderConfig.mockReturnValue(undefined);
      
      expect(() => new OlaAdapter()).toThrow('Ola provider configuration not found');
    });
  });

  describe('authenticate', () => {
    it('should authenticate successfully with valid credentials', async () => {
      const mockAuthResponse = {
        access_token: 'test-access-token',
        token_type: 'Bearer',
        expires_in: 3600
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockAuthResponse)
      });

      await olaAdapter.authenticate();

      expect(fetch).toHaveBeenCalledWith(
        'https://devapi.olacabs.com/v1/oauth/token',
        expect.objectContaining({
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        })
      );

      expect(logger.info).toHaveBeenCalledWith('Ola authentication successful');
    });

    it('should throw error if credentials are missing', async () => {
      mockConfigService.getProviderCredentials.mockReturnValue({});
      olaAdapter = new OlaAdapter();

      await expect(olaAdapter.authenticate()).rejects.toThrow(
        'Ola client credentials not configured'
      );
    });

    it('should throw error if authentication fails', async () => {
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized'
      });

      await expect(olaAdapter.authenticate()).rejects.toThrow(
        'Ola authentication failed: 401 Unauthorized'
      );

      expect(logger.error).toHaveBeenCalledWith(
        'Ola authentication failed',
        expect.any(Object)
      );
    });
  });

  describe('getFareEstimate', () => {
    beforeEach(async () => {
      // Mock successful authentication
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue({
          access_token: 'test-token',
          expires_in: 3600
        })
      });
      await olaAdapter.authenticate();
      jest.clearAllMocks();
    });

    it('should return fare estimate successfully', async () => {
      const mockOlaResponse = {
        fare_estimates: [
          {
            category: 'prime',
            fare_estimate: {
              min_fare: 150,
              max_fare: 200,
              currency: 'INR',
              base_fare: 50,
              distance_fare: 80,
              time_fare: 20,
              service_tax: 15,
              surge_multiplier: 1.0
            },
            eta: 300,
            distance: 15.5,
            duration: 1800
          }
        ],
        request_id: 'ola-request-123',
        status: 'success'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockOlaResponse)
      });

      const result = await olaAdapter.getFareEstimate(mockRideRequest);

      expect(result.success).toBe(true);
      expect(result.provider).toBe('ola');
      expect(result.data).toBeDefined();
      expect(result.data!.vehicleType).toBe(VehicleType.ECONOMY);
      expect(result.data!.estimatedFare.totalEstimate).toBe(175); // Average of 150 and 200
      expect(result.data!.estimatedArrival).toBe(300);
    });

    it('should handle API errors gracefully', async () => {
      (fetch as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

      const result = await olaAdapter.getFareEstimate(mockRideRequest);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Network error');
      expect(logger.error).toHaveBeenCalledWith(
        'Ola fare estimate failed',
        expect.any(Object)
      );
    });

    it('should validate ride request data', async () => {
      const invalidRequest = {
        ...mockRideRequest,
        pickupLocation: {
          ...mockRideRequest.pickupLocation,
          latitude: 0,
          longitude: 0
        }
      };

      const result = await olaAdapter.getFareEstimate(invalidRequest);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Invalid pickup location coordinates');
    });

    it('should handle empty fare estimates', async () => {
      const mockEmptyResponse = {
        fare_estimates: [],
        request_id: 'ola-request-123',
        status: 'success'
      };

      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockEmptyResponse)
      });

      const result = await olaAdapter.getFareEstimate(mockRideRequest);

      expect(result.success).toBe(false);
      expect(result.error).toContain('No Ola ride options available');
    });
  });

  describe('generateDeepLink', () => {
    it('should generate correct deep-link URL', () => {
      const mockRideOption = {
        vehicleType: VehicleType.ECONOMY,
        estimatedFare: {
          baseFare: 50,
          currency: 'INR',
          totalEstimate: 175,
          fareBreakdown: []
        },
        estimatedArrival: 300
      };

      const deepLink = olaAdapter.generateDeepLink(mockRideOption, mockRideRequest);

      expect(deepLink).toContain('olacabs://book');
      expect(deepLink).toContain('pickup=12.9716%2C77.5946');
      expect(deepLink).toContain('drop=12.2958%2C76.6394');
      expect(deepLink).toContain('category=prime');
    });

    it('should handle deep-link generation errors', () => {
      const mockRideOption = {
        vehicleType: VehicleType.ECONOMY,
        estimatedFare: {
          baseFare: 50,
          currency: 'INR',
          totalEstimate: 175,
          fareBreakdown: []
        },
        estimatedArrival: 300
      };

      // Mock an error in URL generation
      const originalURLSearchParams = global.URLSearchParams;
      global.URLSearchParams = jest.fn().mockImplementation(() => {
        throw new Error('URL generation failed');
      });

      const deepLink = olaAdapter.generateDeepLink(mockRideOption, mockRideRequest);

      expect(deepLink).toBe('https://book.olacabs.com/');
      expect(logger.error).toHaveBeenCalledWith(
        'Failed to generate Ola deep-link',
        expect.any(Object)
      );

      // Restore original URLSearchParams
      global.URLSearchParams = originalURLSearchParams;
    });
  });

  describe('checkAvailability', () => {
    it('should return true when service is available', async () => {
      // Mock successful authentication
      (fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue({
          access_token: 'test-token',
          expires_in: 3600
        })
      });

      const isAvailable = await olaAdapter.checkAvailability();

      expect(isAvailable).toBe(true);
    });

    it('should return false when service is unavailable', async () => {
      (fetch as jest.Mock).mockRejectedValueOnce(new Error('Service unavailable'));

      const isAvailable = await olaAdapter.checkAvailability();

      expect(isAvailable).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith(
        'Provider ola is unavailable',
        expect.any(Object)
      );
    });
  });

  describe('getProviderName', () => {
    it('should return correct provider name', () => {
      expect(olaAdapter.getProviderName()).toBe('ola');
    });
  });

  describe('vehicle type mapping', () => {
    it('should correctly parse Ola vehicle categories', () => {
      const testCases = [
        { olaCategory: 'prime', expected: VehicleType.ECONOMY },
        { olaCategory: 'prime_sedan', expected: VehicleType.PREMIUM },
        { olaCategory: 'prime_suv', expected: VehicleType.SUV },
        { olaCategory: 'lux', expected: VehicleType.LUXURY },
        { olaCategory: 's1x', expected: VehicleType.BIKE },
        { olaCategory: 'auto', expected: VehicleType.AUTO }
      ];

      testCases.forEach(({ olaCategory, expected }) => {
        // Access private method through any cast for testing
        const result = (olaAdapter as any).parseOlaVehicleType(olaCategory);
        expect(result).toBe(expected);
      });
    });

    it('should correctly normalize vehicle types to Ola categories', () => {
      const testCases = [
        { vehicleType: VehicleType.ECONOMY, expected: 'prime' },
        { vehicleType: VehicleType.PREMIUM, expected: 'prime_sedan' },
        { vehicleType: VehicleType.SUV, expected: 'prime_suv' },
        { vehicleType: VehicleType.LUXURY, expected: 'lux' },
        { vehicleType: VehicleType.BIKE, expected: 's1x' },
        { vehicleType: VehicleType.AUTO, expected: 'auto' }
      ];

      testCases.forEach(({ vehicleType, expected }) => {
        // Access protected method through any cast for testing
        const result = (olaAdapter as any).normalizeVehicleType(vehicleType);
        expect(result).toBe(expected);
      });
    });
  });
});