import { BaseProviderAdapter } from './BaseProviderAdapter';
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
  VehicleType,
  RequestStatus,
  SortCriteria
} from '../../types';

// Mock implementation for testing
class TestProviderAdapter extends BaseProviderAdapter {
  private shouldFailAuth = false;
  private shouldFailRequest = false;

  constructor(
    config: ProviderConfig,
    credentials: ProviderCredentials,
    rateLimitConfig: RateLimitConfig,
    circuitBreakerConfig: CircuitBreakerConfig
  ) {
    super(config, credentials, rateLimitConfig, circuitBreakerConfig);
  }

  async authenticate(): Promise<void> {
    if (this.shouldFailAuth) {
      throw new Error('Authentication failed');
    }
    this.isAuthenticated = true;
    this.setAuthExpiration(3600); // 1 hour
  }

  async getFareEstimate(request: RideRequest): Promise<ProviderResponse> {
    if (this.shouldFailRequest) {
      throw new Error('API request failed');
    }

    const mockRideOption: RideOption = {
      vehicleType: VehicleType.ECONOMY,
      estimatedFare: {
        baseFare: 100,
        currency: 'INR',
        totalEstimate: 120,
        surgeMultiplier: 1.2
      },
      estimatedArrival: 5
    };

    return this.createSuccessResponse(request.requestId, mockRideOption, 500);
  }

  generateDeepLink(rideOption: RideOption, request: RideRequest): string {
    return `test://ride?pickup=${request.pickupLocation.latitude},${request.pickupLocation.longitude}&destination=${request.destination.latitude},${request.destination.longitude}`;
  }

  // Test helper methods
  setAuthFailure(shouldFail: boolean): void {
    this.shouldFailAuth = shouldFail;
  }

  setRequestFailure(shouldFail: boolean): void {
    this.shouldFailRequest = shouldFail;
  }
}

describe('BaseProviderAdapter', () => {
  let adapter: TestProviderAdapter;
  let mockConfig: ProviderConfig;
  let mockCredentials: ProviderCredentials;
  let mockRateLimitConfig: RateLimitConfig;
  let mockCircuitBreakerConfig: CircuitBreakerConfig;
  let mockRideRequest: RideRequest;

  beforeEach(() => {
    mockConfig = {
      name: 'test-provider',
      baseUrl: 'https://api.test.com',
      apiKey: 'test-key',
      timeout: 5000,
      retryAttempts: 3,
      enabled: true
    };

    mockCredentials = {
      apiKey: 'test-api-key',
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret'
    };

    mockRateLimitConfig = {
      requestsPerMinute: 60,
      requestsPerHour: 1000,
      burstLimit: 10
    };

    mockCircuitBreakerConfig = {
      failureThreshold: 3,
      resetTimeout: 30000,
      monitoringPeriod: 5000
    };

    mockRideRequest = {
      requestId: 'test-request-123',
      userId: 'user-123',
      pickupLocation: {
        latitude: 12.9716,
        longitude: 77.5946,
        address: 'Bangalore, India'
      },
      destination: {
        latitude: 12.2958,
        longitude: 76.6394,
        address: 'Mysore, India'
      },
      requestedTime: new Date(),
      vehicleType: VehicleType.ECONOMY,
      preferences: {
        preferredProviders: ['test-provider'],
        defaultSortCriteria: SortCriteria.PRICE,
        maxWaitTime: 10,
        priceRange: { min: 0, max: 1000 },
        vehicleTypePreferences: [VehicleType.ECONOMY]
      },
      status: RequestStatus.PENDING
    };

    adapter = new TestProviderAdapter(
      mockConfig,
      mockCredentials,
      mockRateLimitConfig,
      mockCircuitBreakerConfig
    );
  });

  describe('Configuration and Setup', () => {
    it('should return correct provider configuration', () => {
      const config = adapter.getConfig();
      expect(config).toEqual(mockConfig);
    });

    it('should return correct provider name', () => {
      const name = adapter.getProviderName();
      expect(name).toBe('test-provider');
    });
  });

  describe('Authentication', () => {
    it('should authenticate successfully', async () => {
      await adapter.authenticate();
      expect(adapter['isAuthenticated']).toBe(true);
    });

    it('should handle authentication failure', async () => {
      adapter.setAuthFailure(true);
      await expect(adapter.authenticate()).rejects.toThrow('Authentication failed');
    });

    it('should check authentication expiration', () => {
      adapter['setAuthExpiration'](-1); // Set expired
      expect(adapter['isAuthExpired']()).toBe(true);
    });
  });

  describe('Availability Check', () => {
    it('should return true when provider is available', async () => {
      const isAvailable = await adapter.checkAvailability();
      expect(isAvailable).toBe(true);
    });

    it('should return false when authentication fails', async () => {
      adapter.setAuthFailure(true);
      const isAvailable = await adapter.checkAvailability();
      expect(isAvailable).toBe(false);
    });
  });

  describe('Request Validation', () => {
    it('should validate valid ride request', () => {
      expect(() => adapter['validateRideRequest'](mockRideRequest)).not.toThrow();
    });

    it('should throw error for invalid pickup location', () => {
      const invalidRequest = {
        ...mockRideRequest,
        pickupLocation: { ...mockRideRequest.pickupLocation, latitude: 0 }
      };
      expect(() => adapter['validateRideRequest'](invalidRequest)).toThrow('Invalid pickup location coordinates');
    });

    it('should throw error for invalid destination', () => {
      const invalidRequest = {
        ...mockRideRequest,
        destination: { ...mockRideRequest.destination, longitude: 0 }
      };
      expect(() => adapter['validateRideRequest'](invalidRequest)).toThrow('Invalid destination coordinates');
    });

    it('should throw error for missing request ID', () => {
      const invalidRequest = { ...mockRideRequest, requestId: '' };
      expect(() => adapter['validateRideRequest'](invalidRequest)).toThrow('Request ID is required');
    });
  });

  describe('Vehicle Type Normalization', () => {
    it('should parse vehicle types correctly', () => {
      expect(adapter['parseVehicleType']('economy')).toBe(VehicleType.ECONOMY);
      expect(adapter['parseVehicleType']('premium')).toBe(VehicleType.PREMIUM);
      expect(adapter['parseVehicleType']('suv')).toBe(VehicleType.SUV);
      expect(adapter['parseVehicleType']('luxury')).toBe(VehicleType.LUXURY);
      expect(adapter['parseVehicleType']('bike')).toBe(VehicleType.BIKE);
      expect(adapter['parseVehicleType']('auto')).toBe(VehicleType.AUTO);
      expect(adapter['parseVehicleType']('unknown')).toBe(VehicleType.ECONOMY);
    });

    it('should normalize vehicle types to string', () => {
      const normalized = adapter['normalizeVehicleType'](VehicleType.ECONOMY);
      expect(normalized).toBe('economy');
    });
  });

  describe('Response Creation', () => {
    it('should create error response correctly', () => {
      const errorResponse = adapter['createErrorResponse']('test-123', 'Test error');
      
      expect(errorResponse.provider).toBe('test-provider');
      expect(errorResponse.requestId).toBe('test-123');
      expect(errorResponse.success).toBe(false);
      expect(errorResponse.error).toBe('Test error');
      expect(errorResponse.timestamp).toBeInstanceOf(Date);
    });

    it('should create success response correctly', () => {
      const mockRideOption: RideOption = {
        vehicleType: VehicleType.ECONOMY,
        estimatedFare: {
          baseFare: 100,
          currency: 'INR',
          totalEstimate: 120
        },
        estimatedArrival: 5
      };

      const successResponse = adapter['createSuccessResponse']('test-123', mockRideOption, 500);
      
      expect(successResponse.provider).toBe('test-provider');
      expect(successResponse.requestId).toBe('test-123');
      expect(successResponse.success).toBe(true);
      expect(successResponse.data).toEqual(mockRideOption);
      expect(successResponse.responseTime).toBe(500);
    });
  });

  describe('Authentication Headers', () => {
    it('should generate correct auth headers with API key', () => {
      const headers = adapter['getAuthHeaders']();
      expect(headers['Authorization']).toBe('Bearer test-api-key');
    });

    it('should use access token over API key when available', () => {
      adapter['credentials'].accessToken = 'access-token-123';
      const headers = adapter['getAuthHeaders']();
      expect(headers['Authorization']).toBe('Bearer access-token-123');
    });
  });

  describe('Deep Link Generation', () => {
    it('should generate deep link correctly', () => {
      const mockRideOption: RideOption = {
        vehicleType: VehicleType.ECONOMY,
        estimatedFare: {
          baseFare: 100,
          currency: 'INR',
          totalEstimate: 120
        },
        estimatedArrival: 5
      };

      const deepLink = adapter.generateDeepLink(mockRideOption, mockRideRequest);
      expect(deepLink).toContain('test://ride');
      expect(deepLink).toContain('pickup=12.9716,77.5946');
      expect(deepLink).toContain('destination=12.2958,76.6394');
    });
  });

  describe('Fare Estimate', () => {
    it('should get fare estimate successfully', async () => {
      const response = await adapter.getFareEstimate(mockRideRequest);
      
      expect(response.success).toBe(true);
      expect(response.provider).toBe('test-provider');
      expect(response.requestId).toBe('test-request-123');
      expect(response.data).toBeDefined();
      expect(response.data?.vehicleType).toBe(VehicleType.ECONOMY);
    });

    it('should handle fare estimate failure', async () => {
      adapter.setRequestFailure(true);
      await expect(adapter.getFareEstimate(mockRideRequest)).rejects.toThrow('API request failed');
    });
  });
});