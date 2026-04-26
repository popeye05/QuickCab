import request from 'supertest';
import express from 'express';
import locationRoutes from './locations';
import { locationValidationService } from '../services/LocationValidationService';
import { Location } from '../types';

// Mock the location validation service
jest.mock('../services/LocationValidationService', () => ({
  locationValidationService: {
    validateAndGeocodeAddress: jest.fn(),
    reverseGeocode: jest.fn(),
    validateLocation: jest.fn(),
    calculateDistance: jest.fn(),
  },
}));

// Mock the auth middleware
jest.mock('../middleware/auth', () => ({
  authMiddleware: (req: any, res: any, next: any) => {
    req.user = { userId: 'test-user-id' };
    next();
  },
}));

// Mock the error handler
jest.mock('../middleware/errorHandler', () => ({
  asyncHandler: (fn: any) => fn,
}));

describe('Location Routes', () => {
  let app: express.Application;
  const mockLocationValidationService = locationValidationService as jest.Mocked<typeof locationValidationService>;

  beforeEach(() => {
    app = express();
    app.use(express.json());
    app.use('/api/locations', locationRoutes);
    jest.clearAllMocks();
  });

  describe('POST /api/locations/validate', () => {
    it('should validate and geocode a valid address', async () => {
      const mockLocation: Location = {
        latitude: 37.4224764,
        longitude: -122.0842499,
        address: '1600 Amphitheatre Parkway, Mountain View, CA 94043, USA',
        placeId: 'ChIJtYuu0V25j4ARwu5e4wwRYgE',
      };

      mockLocationValidationService.validateAndGeocodeAddress.mockResolvedValue(mockLocation);

      const response = await request(app)
        .post('/api/locations/validate')
        .send({ address: '1600 Amphitheatre Parkway, Mountain View, CA' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        data: mockLocation,
      });
      expect(mockLocationValidationService.validateAndGeocodeAddress).toHaveBeenCalledWith(
        '1600 Amphitheatre Parkway, Mountain View, CA'
      );
    });

    it('should return 400 when address is missing', async () => {
      const response = await request(app)
        .post('/api/locations/validate')
        .send({});

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('MISSING_ADDRESS');
      expect(response.body.error.message).toBe('Address is required');
    });

    it('should return 400 when address validation fails', async () => {
      mockLocationValidationService.validateAndGeocodeAddress.mockRejectedValue(
        new Error('Address not found. Please check the address and try again.')
      );

      const response = await request(app)
        .post('/api/locations/validate')
        .send({ address: 'Invalid Address 12345' });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('VALIDATION_FAILED');
      expect(response.body.error.message).toBe('Address not found. Please check the address and try again.');
    });

    it('should handle service errors gracefully', async () => {
      mockLocationValidationService.validateAndGeocodeAddress.mockRejectedValue(
        new Error('Service temporarily unavailable')
      );

      const response = await request(app)
        .post('/api/locations/validate')
        .send({ address: '123 Main St' });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('POST /api/locations/geocode', () => {
    it('should reverse geocode valid coordinates', async () => {
      const mockLocation: Location = {
        latitude: 37.4224764,
        longitude: -122.0842499,
        address: '1600 Amphitheatre Parkway, Mountain View, CA 94043, USA',
        placeId: 'ChIJtYuu0V25j4ARwu5e4wwRYgE',
      };

      mockLocationValidationService.reverseGeocode.mockResolvedValue(mockLocation);

      const response = await request(app)
        .post('/api/locations/geocode')
        .send({ latitude: 37.4224764, longitude: -122.0842499 });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        data: mockLocation,
      });
      expect(mockLocationValidationService.reverseGeocode).toHaveBeenCalledWith(37.4224764, -122.0842499);
    });

    it('should return 400 when coordinates are missing', async () => {
      const response = await request(app)
        .post('/api/locations/geocode')
        .send({ latitude: 37.4224764 }); // Missing longitude

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('MISSING_COORDINATES');
      expect(response.body.error.message).toBe('Latitude and longitude are required');
    });

    it('should return 400 when coordinates are not numbers', async () => {
      const response = await request(app)
        .post('/api/locations/geocode')
        .send({ latitude: '37.4224764', longitude: -122.0842499 });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('INVALID_COORDINATES');
      expect(response.body.error.message).toBe('Latitude and longitude must be numbers');
    });

    it('should return 400 when reverse geocoding fails', async () => {
      mockLocationValidationService.reverseGeocode.mockRejectedValue(
        new Error('Unable to determine address for the provided coordinates.')
      );

      const response = await request(app)
        .post('/api/locations/geocode')
        .send({ latitude: 0, longitude: 0 });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('GEOCODING_FAILED');
    });
  });

  describe('POST /api/locations/distance', () => {
    const location1: Location = {
      latitude: 40.7128,
      longitude: -74.0060,
      address: 'New York, NY',
    };

    const location2: Location = {
      latitude: 34.0522,
      longitude: -118.2437,
      address: 'Los Angeles, CA',
    };

    it('should calculate distance between two valid locations', async () => {
      mockLocationValidationService.validateLocation.mockReturnValue(true);
      mockLocationValidationService.calculateDistance.mockReturnValue(3944.42);

      const response = await request(app)
        .post('/api/locations/distance')
        .send({ location1, location2 });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        data: {
          distance: 3944.42,
          unit: 'km',
          location1,
          location2,
        },
      });
      expect(mockLocationValidationService.validateLocation).toHaveBeenCalledWith(location1);
      expect(mockLocationValidationService.validateLocation).toHaveBeenCalledWith(location2);
      expect(mockLocationValidationService.calculateDistance).toHaveBeenCalledWith(location1, location2);
    });

    it('should return 400 when locations are missing', async () => {
      const response = await request(app)
        .post('/api/locations/distance')
        .send({ location1 }); // Missing location2

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('MISSING_LOCATIONS');
      expect(response.body.error.message).toBe('Both location1 and location2 are required');
    });

    it('should return 400 when location data is invalid', async () => {
      mockLocationValidationService.validateLocation
        .mockReturnValueOnce(true)  // location1 is valid
        .mockReturnValueOnce(false); // location2 is invalid

      const response = await request(app)
        .post('/api/locations/distance')
        .send({ location1, location2 });

      expect(response.status).toBe(400);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('INVALID_LOCATION_DATA');
      expect(response.body.error.message).toBe('Invalid location data provided');
    });

    it('should return 500 when distance calculation fails', async () => {
      mockLocationValidationService.validateLocation.mockReturnValue(true);
      mockLocationValidationService.calculateDistance.mockImplementation(() => {
        throw new Error('Calculation error');
      });

      const response = await request(app)
        .post('/api/locations/distance')
        .send({ location1, location2 });

      expect(response.status).toBe(500);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('DISTANCE_CALCULATION_FAILED');
    });
  });
});