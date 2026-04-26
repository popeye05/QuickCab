import { RapidoAdapter } from './RapidoAdapter';
import { ProviderConfigService } from './ProviderConfigService';
import { RideRequest, VehicleType, RequestStatus } from '../../types';
import { logger } from '../../utils/logger';

// Mock dependencies
jest.mock('./ProviderConfigService');
jest.mock('../../utils/logger');

// Mock fetch globally
global.fetch = jest.fn();

describe('RapidoAdapter', () => {
  let adapter: RapidoAdapter;
  let mockConfigService: jest.Mocked<ProviderConfigService>;
  let mockFetch: jest.MockedFunction<typeof fetch>;

  const mockConfig = {
    name: 'rapido',
    baseUrl: 'https://api.rapido.bike/v1',
    apiKey: 'test-api-key',
    timeout: 8000,
    retryAttempts: 2,
    enabled: true
  };

  const mockCredentials = {
    apiKey: 'test-api-key'
  };

  const mockRateLimitConfig = {
    requestsPerMinute: 50,
    requestsPerHour: 300,
    burstLimit: 5
  };

  const mockCircuitBreakerConfig = {
    failureThreshold: 3,
    resetTimeout: 30000,
    monitoringPeriod: 5000
  };

  const mockRideRequest: RideRequest = {
    requestId: 'test-request-123',
    userId: 'user-123',
    pickupLocation: {
      latitude: 12.9716,
      longitude: 77.5946,
      address: 'MG Road, Bangalore'
    },
    destination: {
      latitude: 12.9352,
      longitude: 77.6245,
      address: 'Koramangala, Bangalore'
    },
    requestedTime: new Date(),
    vehicleType: VehicleType.BIKE,
    preferences: {
      preferredProviders: ['rapido'],
      defaultSortCriteria: 'price' as any,
      maxWaitTime: 300,
      priceRange: { min: 0, max: 1000 },
      vehicleTypePreferences: [VehicleType.BIKE]
    },
    status: RequestStatus.PENDING
  };

  beforeEach(() => {
    jest.clearAllMocks();
    
    mockFetch = global.fetch as jest.MockedFunction<typeof fetch>;
    
    // Mock ProviderConfigService
    mockConfigService = {
      getProviderConfig: jest.fn().mockReturnValue(mockConfig),
      getProviderCredentials: jest.fn().mockReturnValue(mockCredentials),
      getRateLimitConfig: jest.fn().mockReturnValue(mockRateLimitConfig),
      getCircuitBreakerConfig: jest.fn().mockReturnValue(mockCircuitBreakerConfig),
    } as any;

    (ProviderConfigService.getInstance as jest.Mock).mockReturnValue(mockConfigService);
    
    adapter = new RapidoAdapter();
  });

  describe('constructor', () => {
    it('should initialize with correct configuration', () => {
      expect(mockConfigService.getProviderConfig).toHaveBeenCalledWith('rapido');
      expect(mockConfigService.getProviderCredentials).toHaveBeenCalledWith('rapido');
      expect(mockConfigService.getRateLimitConfig).toHaveBeenCalledWith('rapido');
      expect(mockConfigService.getCircuitBreakerConfig).toHaveBeenCalledWith('rapido');
    });

    it('should throw error if configuration is missing', () => {
      mockConfigService.getProviderConfig.mockReturnValue(undefined);
      
      expect(() => new RapidoAdapter()).toThrow('Rapido provider configuration not found');
    });
  });

  describe('authenticate', () => {
    it('should authenticate successfully with valid API key', async () => {
      const mockAuthResponse = {
        success: true,
        data: {
          access_token: 'valid-token',
          expires_in: 86400
        }
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockAuthResponse)
      } as any);

      await adapter.authenticate();

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.rapido.bike/v1/auth/verify',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({
            'Authorization': 'Bearer test-api-key',
            'Content-Type': 'application/json'
          })
        })
      );

      expect(logger.info).toHaveBeenCalledWith('Rapido authentication successful');
    });

    it('should throw error if API key is missing', async () => {
      mockConfigService.getProviderCredentials.mockReturnValue({});
      adapter = new RapidoAdapter();

      await expect(adapter.authenticate()).rejects.toThrow('Rapido API key not configured');
    });

    it('should throw error if authentication fails', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized'
      } as any);

      await expect(adapter.authenticate()).rejects.toThrow('Rapido authentication failed: 401 Unauthorized');
    });

    it('should throw error if API returns unsuccessful response', async () => {
      const mockAuthResponse = {
        success: false,
        message: 'Invalid API key'
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockAuthResponse)
      } as any);

      await expect(adapter.authenticate()).rejects.toThrow('Rapido authentication failed: Invalid API key');
    });
  });

  describe('getFareEstimate', () => {
    beforeEach(async () => {
      // Mock successful authentication
      const mockAuthResponse = {
        success: true,
        data: { access_token: 'valid-token', expires_in: 86400 }
      };
      
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockAuthResponse)
      } as any);
      
      await adapter.authenticate();
      jest.clearAllMocks();
    });

    it('should get fare estimate successfully', async () => {
      const mockFareResponse = {
        success: true,
        data: {
          estimates: [
            {
              ride_type: 'bike',
              fare: {
                base_fare: 15,
                distance_fare: 25,
                time_fare: 5,
                total_fare: 45,
                currency: 'INR',
                surge_factor: 1.0
              },
              eta_minutes: 8,
              distance_km: 5.2,
              duration_minutes: 15,
              available: true
            }
          ],
          request_id: 'rapido-req-123'
        }
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockFareResponse)
      } as any);

      const result = await adapter.getFareEstimate(mockRideRequest);

      expect(result.success).toBe(true);
      expect(result.provider).toBe('rapido');
      expect(result.requestId).toBe('test-request-123');
      expect(result.data).toBeDefined();
      expect(result.data!.vehicleType).toBe(VehicleType.BIKE);
      expect(result.data!.estimatedFare.totalEstimate).toBe(45);
      expect(result.data!.estimatedFare.currency).toBe('INR');
      expect(result.data!.estimatedArrival).toBe(480); // 8 minutes in seconds
    });

    it('should handle multiple ride types and select preferred one', async () => {
      const mockFareResponse = {
        success: true,
        data: {
          estimates: [
            {
              ride_type: 'auto',
              fare: { base_fare: 20, distance_fare: 30, time_fare: 8, total_fare: 58, currency: 'INR' },
              eta_minutes: 10,
              distance_km: 5.2,
              duration_minutes: 18,
              available: true
            },
            {
              ride_type: 'bike',
              fare: { base_fare: 15, distance_fare: 25, time_fare: 5, total_fare: 45, currency: 'INR' },
              eta_minutes: 8,
              distance_km: 5.2,
              duration_minutes: 15,
              available: true
            }
          ],
          request_id: 'rapido-req-123'
        }
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockFareResponse)
      } as any);

      const result = await adapter.getFareEstimate(mockRideRequest);

      expect(result.success).toBe(true);
      expect(result.data!.vehicleType).toBe(VehicleType.BIKE);
      expect(result.data!.estimatedFare.totalEstimate).toBe(45);
    });

    it('should handle unavailable rides gracefully', async () => {
      const mockFareResponse = {
        success: true,
        data: {
          estimates: [
            {
              ride_type: 'bike',
              fare: { base_fare: 15, distance_fare: 25, time_fare: 5, total_fare: 45, currency: 'INR' },
              eta_minutes: 8,
              distance_km: 5.2,
              duration_minutes: 15,
              available: false
            }
          ],
          request_id: 'rapido-req-123'
        }
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockFareResponse)
      } as any);

      const result = await adapter.getFareEstimate(mockRideRequest);

      expect(result.success).toBe(false);
      expect(result.error).toBe('No suitable Rapido ride options available');
    });

    it('should handle API errors gracefully', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error'
      } as any);

      const result = await adapter.getFareEstimate(mockRideRequest);

      expect(result.success).toBe(false);
      expect(result.error).toContain('HTTP 500');
    });

    it('should validate ride request parameters', async () => {
      const invalidRequest = {
        ...mockRideRequest,
        pickupLocation: { ...mockRideRequest.pickupLocation, latitude: 0 }
      };

      const result = await adapter.getFareEstimate(invalidRequest);

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid pickup location coordinates');
    });
  });

  describe('generateDeepLink', () => {
    const mockRideOption = {
      vehicleType: VehicleType.BIKE,
      estimatedFare: {
        baseFare: 15,
        currency: 'INR',
        totalEstimate: 45,
        fareBreakdown: []
      },
      estimatedArrival: 480
    };

    it('should generate correct deep-link for bike ride', () => {
      const deepLink = adapter.generateDeepLink(mockRideOption, mockRideRequest);

      expect(deepLink).toContain('rapido://book?');
      expect(deepLink).toContain('pickup_lat=12.9716');
      expect(deepLink).toContain('pickup_lng=77.5946');
      expect(deepLink).toContain('drop_lat=12.9352');
      expect(deepLink).toContain('drop_lng=77.6245');
      expect(deepLink).toContain('ride_type=bike');
    });

    it('should generate correct deep-link for auto ride', () => {
      const autoRideOption = { ...mockRideOption, vehicleType: VehicleType.AUTO };
      
      const deepLink = adapter.generateDeepLink(autoRideOption, mockRideRequest);

      expect(deepLink).toContain('ride_type=auto');
    });

    it('should handle deep-link generation errors gracefully', () => {
      const invalidRequest = { ...mockRideRequest, pickupLocation: null as any };
      
      const deepLink = adapter.generateDeepLink(mockRideOption, invalidRequest);

      expect(deepLink).toBe('https://rapido.bike/');
      expect(logger.error).toHaveBeenCalledWith(
        'Failed to generate Rapido deep-link',
        expect.any(Object)
      );
    });
  });

  describe('checkAvailability', () => {
    it('should return true when service is available', async () => {
      const mockAuthResponse = {
        success: true,
        data: { access_token: 'valid-token', expires_in: 86400 }
      };
      
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockAuthResponse)
      } as any);

      const isAvailable = await adapter.checkAvailability();

      expect(isAvailable).toBe(true);
    });

    it('should return false when service is unavailable', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      const isAvailable = await adapter.checkAvailability();

      expect(isAvailable).toBe(false);
    });
  });

  describe('vehicle type mapping', () => {
    it('should correctly map vehicle types to Rapido ride types', () => {
      const testCases = [
        { input: VehicleType.BIKE, expected: 'bike' },
        { input: VehicleType.AUTO, expected: 'auto' },
        { input: VehicleType.ECONOMY, expected: 'cab' },
        { input: VehicleType.PREMIUM, expected: 'bike' }, // Default fallback
      ];

      testCases.forEach(({ input, expected }) => {
        // Access private method through any casting for testing
        const result = (adapter as any).normalizeVehicleType(input);
        expect(result).toBe(expected);
      });
    });

    it('should correctly parse Rapido ride types to standard vehicle types', () => {
      const testCases = [
        { input: 'bike', expected: VehicleType.BIKE },
        { input: 'motorcycle', expected: VehicleType.BIKE },
        { input: 'auto', expected: VehicleType.AUTO },
        { input: 'rickshaw', expected: VehicleType.AUTO },
        { input: 'cab', expected: VehicleType.ECONOMY },
        { input: 'unknown_type', expected: VehicleType.BIKE }, // Default fallback
      ];

      testCases.forEach(({ input, expected }) => {
        // Access private method through any casting for testing
        const result = (adapter as any).parseRapidoVehicleType(input);
        expect(result).toBe(expected);
      });
    });
  });

  describe('getProviderName', () => {
    it('should return correct provider name', () => {
      expect(adapter.getProviderName()).toBe('rapido');
    });
  });

  describe('getConfig', () => {
    it('should return provider configuration', () => {
      const config = adapter.getConfig();
      expect(config).toEqual(mockConfig);
    });
  });
});