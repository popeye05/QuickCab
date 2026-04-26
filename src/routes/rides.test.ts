import request from 'supertest';
import { app } from '../server';
import { RideComparisonService } from '../services/RideComparisonService';
import { RequestStatus, VehicleType, SortCriteria } from '../types';
import jwt from 'jsonwebtoken';
import { config } from '../config/config';

// Mock the RideComparisonService
jest.mock('../services/RideComparisonService');
const MockedRideComparisonService = RideComparisonService as jest.MockedClass<typeof RideComparisonService>;

describe('Ride Routes', () => {
  let authToken: string;
  let mockRideComparisonService: jest.Mocked<RideComparisonService>;

  beforeEach(() => {
    // Create a valid JWT token for testing
    authToken = jwt.sign(
      { userId: 'test-user-123', email: 'test@example.com' },
      config.jwt.secret,
      { expiresIn: '1h' }
    );

    // Reset all mocks
    jest.clearAllMocks();
    
    // Create mock instance
    mockRideComparisonService = {
      initiateComparison: jest.fn(),
      getComparisonStatus: jest.fn(),
      getPriceUpdates: jest.fn(),
      healthCheck: jest.fn(),
    } as any;

    // Mock the constructor to return our mock instance
    MockedRideComparisonService.mockImplementation(() => mockRideComparisonService);
  });

  describe('POST /api/rides/compare', () => {
    const validRequest = {
      pickupLocation: {
        latitude: 40.7128,
        longitude: -74.0060,
        address: '123 Main St, New York, NY'
      },
      destination: {
        latitude: 40.7589,
        longitude: -73.9851,
        address: '456 Broadway, New York, NY'
      },
      vehicleType: VehicleType.ECONOMY,
      preferences: {
        defaultSortCriteria: SortCriteria.PRICE,
        maxWaitTime: 600,
        priceRange: { min: 0, max: 100 },
        preferredProviders: ['uber', 'ola'],
        vehicleTypePreferences: [VehicleType.ECONOMY, VehicleType.PREMIUM]
      }
    };

    it('should initiate comparison successfully with valid data', async () => {
      const mockResult = {
        requestId: 'test-request-123',
        status: RequestStatus.PENDING
      };

      mockRideComparisonService.initiateComparison.mockResolvedValue(mockResult);

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(validRequest);

      expect(response.status).toBe(202);
      expect(response.body.success).toBe(true);
      expect(response.body.data.requestId).toBe('test-request-123');
      expect(response.body.data.status).toBe(RequestStatus.PENDING);
      expect(response.body.data.message).toContain('initiated');

      expect(mockRideComparisonService.initiateComparison).toHaveBeenCalledWith(
        'test-user-123',
        validRequest.pickupLocation,
        validRequest.destination,
        validRequest.vehicleType,
        validRequest.preferences
      );
    });

    it('should return 401 without authentication', async () => {
      const response = await request(app)
        .post('/api/rides/compare')
        .send(validRequest);

      expect(response.status).toBe(401);
    });

    it('should return 400 for missing pickup location', async () => {
      const invalidRequest: any = { ...validRequest };
      delete (invalidRequest as any).pickupLocation;

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidRequest);

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('INVALID_PICKUP_LOCATION');
    });

    it('should return 400 for invalid pickup coordinates', async () => {
      const invalidRequest = {
        ...validRequest,
        pickupLocation: {
          latitude: 'invalid',
          longitude: -74.0060,
          address: '123 Main St'
        }
      };

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidRequest);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_PICKUP_LOCATION');
    });

    it('should return 400 for missing destination', async () => {
      const invalidRequest: any = { ...validRequest };
      delete (invalidRequest as any).destination;

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidRequest);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_DESTINATION');
    });

    it('should return 400 for invalid vehicle type', async () => {
      const invalidRequest = {
        ...validRequest,
        vehicleType: 'invalid-type'
      };

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidRequest);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_VEHICLE_TYPE');
    });

    it('should return 400 for invalid sort criteria in preferences', async () => {
      const invalidRequest = {
        ...validRequest,
        preferences: {
          ...validRequest.preferences,
          defaultSortCriteria: 'invalid-criteria'
        }
      };

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidRequest);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_SORT_CRITERIA');
    });

    it('should return 400 for invalid vehicle type preferences', async () => {
      const invalidRequest = {
        ...validRequest,
        preferences: {
          ...validRequest.preferences,
          vehicleTypePreferences: ['invalid-type', VehicleType.ECONOMY]
        }
      };

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidRequest);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_VEHICLE_TYPE_PREFERENCES');
    });

    it('should handle service errors gracefully', async () => {
      mockRideComparisonService.initiateComparison.mockRejectedValue(
        new Error('Service unavailable')
      );

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(validRequest);

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('COMPARISON_INITIATION_FAILED');
    });

    it('should work without optional fields', async () => {
      const minimalRequest = {
        pickupLocation: validRequest.pickupLocation,
        destination: validRequest.destination
      };

      const mockResult = {
        requestId: 'test-request-456',
        status: RequestStatus.PENDING
      };

      mockRideComparisonService.initiateComparison.mockResolvedValue(mockResult);

      const response = await request(app)
        .post('/api/rides/compare')
        .set('Authorization', `Bearer ${authToken}`)
        .send(minimalRequest);

      expect(response.status).toBe(202);
      expect(response.body.success).toBe(true);
      expect(mockRideComparisonService.initiateComparison).toHaveBeenCalledWith(
        'test-user-123',
        minimalRequest.pickupLocation,
        minimalRequest.destination,
        undefined,
        undefined
      );
    });
  });

  describe('GET /api/rides/status/:requestId', () => {
    const validRequestId = '550e8400-e29b-41d4-a716-446655440000';

    it('should return status for pending request', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'test-user-123',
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        }
      };

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);
      mockRideComparisonService.getPriceUpdates.mockResolvedValue([]);

      const response = await request(app)
        .get(`/api/rides/status/${validRequestId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.requestId).toBe(validRequestId);
      expect(response.body.data.status).toBe(RequestStatus.PENDING);
    });

    it('should return completed status with results', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'test-user-123',
        status: RequestStatus.COMPLETED,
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        },
        results: {
          rides: [
            {
              provider: 'uber',
              vehicleType: VehicleType.ECONOMY,
              price: 25.50,
              currency: 'USD',
              estimatedArrival: 300,
              confidence: 0.9,
              deepLink: 'uber://book',
              savings: 5.00,
              originalResponse: {} as any
            }
          ],
          savings: {
            totalSavings: 5.00,
            percentageSavings: 16.39,
            cheapestOption: {} as any,
            mostExpensiveOption: {} as any
          },
          totalProviders: 3,
          successfulProviders: 2,
          failedProviders: 1
        }
      };

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);
      mockRideComparisonService.getPriceUpdates.mockResolvedValue([]);

      const response = await request(app)
        .get(`/api/rides/status/${validRequestId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe(RequestStatus.COMPLETED);
      expect(response.body.data.results).toBeDefined();
      expect(response.body.data.results.rides).toHaveLength(1);
      expect(response.body.data.results.summary.totalProviders).toBe(3);
    });

    it('should return failed status with error', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'test-user-123',
        status: RequestStatus.FAILED,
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        },
        error: 'All providers failed to respond'
      };

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);
      mockRideComparisonService.getPriceUpdates.mockResolvedValue([]);

      const response = await request(app)
        .get(`/api/rides/status/${validRequestId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.status).toBe(RequestStatus.FAILED);
      expect(response.body.data.error).toBe('All providers failed to respond');
    });

    it('should return 401 without authentication', async () => {
      const response = await request(app)
        .get(`/api/rides/status/${validRequestId}`);

      expect(response.status).toBe(401);
    });

    it('should return 400 for invalid request ID format', async () => {
      const response = await request(app)
        .get('/api/rides/status/invalid-id')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_REQUEST_ID');
    });

    it('should return 404 for non-existent request', async () => {
      mockRideComparisonService.getComparisonStatus.mockResolvedValue(null);

      const response = await request(app)
        .get(`/api/rides/status/${validRequestId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('REQUEST_NOT_FOUND');
    });

    it('should return 403 for unauthorized access to request', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'different-user-456', // Different user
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        }
      };

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);

      const response = await request(app)
        .get(`/api/rides/status/${validRequestId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('ACCESS_DENIED');
    });

    it('should include price updates when available', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'test-user-123',
        status: RequestStatus.COMPLETED,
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        },
        results: {
          rides: [],
          savings: {} as any,
          totalProviders: 1,
          successfulProviders: 1,
          failedProviders: 0
        }
      };

      const mockPriceUpdates = [
        {
          requestId: validRequestId,
          provider: 'uber',
          oldPrice: 25.00,
          newPrice: 30.00,
          timestamp: new Date(),
          changePercentage: 20.00
        }
      ];

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);
      mockRideComparisonService.getPriceUpdates.mockResolvedValue(mockPriceUpdates);

      const response = await request(app)
        .get(`/api/rides/status/${validRequestId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.priceUpdates).toHaveLength(1);
      expect(response.body.data.priceUpdates[0].provider).toBe('uber');
      expect(response.body.data.priceUpdates[0].changePercentage).toBe(20.00);
    });

    it('should handle service errors gracefully', async () => {
      mockRideComparisonService.getComparisonStatus.mockRejectedValue(
        new Error('Redis connection failed')
      );

      const response = await request(app)
        .get(`/api/rides/status/${validRequestId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe('STATUS_CHECK_FAILED');
    });
  });

  describe('POST /api/rides/book', () => {
    const validRequestId = '550e8400-e29b-41d4-a716-446655440000';
    const bookingRequest = {
      requestId: validRequestId,
      provider: 'uber',
      vehicleType: VehicleType.ECONOMY
    };

    it('should generate booking link successfully', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'test-user-123',
        status: RequestStatus.COMPLETED,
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        },
        results: {
          rides: [
            {
              provider: 'uber',
              vehicleType: VehicleType.ECONOMY,
              price: 25.50,
              currency: 'USD',
              estimatedArrival: 300,
              confidence: 0.9,
              deepLink: 'uber://book?type=economy',
              savings: 5.00,
              originalResponse: {} as any
            }
          ],
          savings: {} as any,
          totalProviders: 1,
          successfulProviders: 1,
          failedProviders: 0
        }
      };

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);

      const response = await request(app)
        .post('/api/rides/book')
        .set('Authorization', `Bearer ${authToken}`)
        .send(bookingRequest);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.deepLink).toBe('uber://book?type=economy');
      expect(response.body.data.provider).toBe('uber');
      expect(response.body.data.estimatedPrice).toBe(25.50);
      expect(response.body.data.savings).toBe(5.00);
    });

    it('should return 401 without authentication', async () => {
      const response = await request(app)
        .post('/api/rides/book')
        .send(bookingRequest);

      expect(response.status).toBe(401);
    });

    it('should return 400 for missing required fields', async () => {
      const invalidRequest = {
        requestId: validRequestId
        // Missing provider and vehicleType
      };

      const response = await request(app)
        .post('/api/rides/book')
        .set('Authorization', `Bearer ${authToken}`)
        .send(invalidRequest);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('MISSING_REQUIRED_FIELDS');
    });

    it('should return 404 for non-existent request', async () => {
      mockRideComparisonService.getComparisonStatus.mockResolvedValue(null);

      const response = await request(app)
        .post('/api/rides/book')
        .set('Authorization', `Bearer ${authToken}`)
        .send(bookingRequest);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('REQUEST_NOT_FOUND');
    });

    it('should return 403 for unauthorized access', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'different-user-456', // Different user
        status: RequestStatus.COMPLETED,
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        },
        results: {
          rides: [],
          savings: {} as any,
          totalProviders: 1,
          successfulProviders: 1,
          failedProviders: 0
        }
      };

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);

      const response = await request(app)
        .post('/api/rides/book')
        .set('Authorization', `Bearer ${authToken}`)
        .send(bookingRequest);

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('ACCESS_DENIED');
    });

    it('should return 400 for incomplete comparison', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'test-user-123',
        status: RequestStatus.PROCESSING, // Not completed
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        }
      };

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);

      const response = await request(app)
        .post('/api/rides/book')
        .set('Authorization', `Bearer ${authToken}`)
        .send(bookingRequest);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('COMPARISON_NOT_COMPLETED');
    });

    it('should return 404 for non-existent ride option', async () => {
      const mockRequest = {
        requestId: validRequestId,
        userId: 'test-user-123',
        status: RequestStatus.COMPLETED,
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
        createdAt: new Date(),
        updatedAt: new Date(),
        preferences: {
          defaultSortCriteria: SortCriteria.PRICE,
          maxWaitTime: 600,
          priceRange: { min: 0, max: 100 },
          preferredProviders: ['uber'],
          vehicleTypePreferences: [VehicleType.ECONOMY]
        },
        results: {
          rides: [
            {
              provider: 'ola', // Different provider
              vehicleType: VehicleType.PREMIUM, // Different vehicle type
              price: 25.50,
              currency: 'USD',
              estimatedArrival: 300,
              confidence: 0.9,
              deepLink: 'ola://book',
              savings: 5.00,
              originalResponse: {} as any
            }
          ],
          savings: {} as any,
          totalProviders: 1,
          successfulProviders: 1,
          failedProviders: 0
        }
      };

      mockRideComparisonService.getComparisonStatus.mockResolvedValue(mockRequest);

      const response = await request(app)
        .post('/api/rides/book')
        .set('Authorization', `Bearer ${authToken}`)
        .send(bookingRequest);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('RIDE_OPTION_NOT_FOUND');
    });

    it('should handle service errors gracefully', async () => {
      mockRideComparisonService.getComparisonStatus.mockRejectedValue(
        new Error('Service error')
      );

      const response = await request(app)
        .post('/api/rides/book')
        .set('Authorization', `Bearer ${authToken}`)
        .send(bookingRequest);

      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe('BOOKING_FAILED');
    });
  });
});