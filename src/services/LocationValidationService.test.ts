import { LocationValidationService } from './LocationValidationService';
import { Location } from '../types';

// Mock the Google Maps client
jest.mock('@googlemaps/google-maps-services-js', () => ({
  Client: jest.fn().mockImplementation(() => ({
    geocode: jest.fn(),
  })),
}));

// Mock the config
jest.mock('../config/config', () => ({
  config: {
    externalApis: {
      googleMaps: {
        apiKey: 'test-api-key',
      },
    },
  },
}));

// Mock the logger
jest.mock('../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

describe('LocationValidationService', () => {
  let service: LocationValidationService;
  let mockGeocode: jest.Mock;

  beforeEach(() => {
    // Create a fresh service instance for each test
    service = new LocationValidationService();
    
    // Get the mock geocode function
    const { Client } = require('@googlemaps/google-maps-services-js');
    const mockClient = new Client();
    mockGeocode = mockClient.geocode;
    
    // Replace the service's client with our mock
    (service as any).googleMapsClient = mockClient;
    
    jest.clearAllMocks();
  });

  describe('validateCoordinates', () => {
    it('should return true for valid coordinates', () => {
      expect(service.validateCoordinates(40.7128, -74.0060)).toBe(true); // New York
      expect(service.validateCoordinates(0, 0)).toBe(true); // Equator/Prime Meridian
      expect(service.validateCoordinates(-90, -180)).toBe(true); // Extreme valid values
      expect(service.validateCoordinates(90, 180)).toBe(true); // Extreme valid values
    });

    it('should return false for invalid coordinates', () => {
      expect(service.validateCoordinates(91, 0)).toBe(false); // Latitude too high
      expect(service.validateCoordinates(-91, 0)).toBe(false); // Latitude too low
      expect(service.validateCoordinates(0, 181)).toBe(false); // Longitude too high
      expect(service.validateCoordinates(0, -181)).toBe(false); // Longitude too low
      expect(service.validateCoordinates(NaN, 0)).toBe(false); // NaN latitude
      expect(service.validateCoordinates(0, NaN)).toBe(false); // NaN longitude
    });

    it('should return false for non-number inputs', () => {
      expect(service.validateCoordinates('40.7128' as any, -74.0060)).toBe(false);
      expect(service.validateCoordinates(40.7128, '-74.0060' as any)).toBe(false);
      expect(service.validateCoordinates(null as any, 0)).toBe(false);
      expect(service.validateCoordinates(undefined as any, 0)).toBe(false);
    });
  });

  describe('validateLocation', () => {
    it('should return true for valid location objects', () => {
      const validLocation: Location = {
        latitude: 40.7128,
        longitude: -74.0060,
        address: '123 Main St, New York, NY',
        placeId: 'ChIJOwg_06VPwokRYv534QaPC8g',
      };
      expect(service.validateLocation(validLocation)).toBe(true);
    });

    it('should return true for valid location without placeId', () => {
      const validLocation: Location = {
        latitude: 40.7128,
        longitude: -74.0060,
        address: '123 Main St, New York, NY',
      };
      expect(service.validateLocation(validLocation)).toBe(true);
    });

    it('should return false for invalid coordinates in location', () => {
      const invalidLocation: Location = {
        latitude: 91, // Invalid latitude
        longitude: -74.0060,
        address: '123 Main St, New York, NY',
      };
      expect(service.validateLocation(invalidLocation)).toBe(false);
    });

    it('should return false for missing or invalid address', () => {
      const invalidLocation1: Location = {
        latitude: 40.7128,
        longitude: -74.0060,
        address: '', // Empty address
      };
      expect(service.validateLocation(invalidLocation1)).toBe(false);

      const invalidLocation2: Location = {
        latitude: 40.7128,
        longitude: -74.0060,
        address: 'a'.repeat(501), // Too long address
      };
      expect(service.validateLocation(invalidLocation2)).toBe(false);
    });

    it('should return false for invalid placeId', () => {
      const invalidLocation: Location = {
        latitude: 40.7128,
        longitude: -74.0060,
        address: '123 Main St, New York, NY',
        placeId: '', // Empty placeId
      };
      expect(service.validateLocation(invalidLocation)).toBe(false);
    });

    it('should return false for null or non-object input', () => {
      expect(service.validateLocation(null as any)).toBe(false);
      expect(service.validateLocation(undefined as any)).toBe(false);
      expect(service.validateLocation('not an object' as any)).toBe(false);
    });
  });

  describe('calculateDistance', () => {
    it('should calculate distance between two locations correctly', () => {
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

      const distance = service.calculateDistance(location1, location2);
      // Distance between NYC and LA is approximately 3944 km
      expect(distance).toBeGreaterThan(3900);
      expect(distance).toBeLessThan(4000);
    });

    it('should return 0 for identical locations', () => {
      const location: Location = {
        latitude: 40.7128,
        longitude: -74.0060,
        address: 'New York, NY',
      };

      const distance = service.calculateDistance(location, location);
      expect(distance).toBe(0);
    });

    it('should throw error for invalid locations', () => {
      const validLocation: Location = {
        latitude: 40.7128,
        longitude: -74.0060,
        address: 'New York, NY',
      };
      const invalidLocation: Location = {
        latitude: 91, // Invalid
        longitude: -74.0060,
        address: 'Invalid Location',
      };

      expect(() => {
        service.calculateDistance(validLocation, invalidLocation);
      }).toThrow('Invalid location data provided for distance calculation');
    });
  });

  describe('validateAndGeocodeAddress', () => {
    it('should throw error for empty or invalid address input', async () => {
      await expect(service.validateAndGeocodeAddress('')).rejects.toThrow(
        'Address is required and must be a non-empty string'
      );
      await expect(service.validateAndGeocodeAddress('   ')).rejects.toThrow(
        'Address is required and must be a non-empty string'
      );
      await expect(service.validateAndGeocodeAddress(null as any)).rejects.toThrow(
        'Address is required and must be a non-empty string'
      );
    });

    it('should throw error for address that is too long', async () => {
      const longAddress = 'a'.repeat(501);
      await expect(service.validateAndGeocodeAddress(longAddress)).rejects.toThrow(
        'Address must be less than 500 characters'
      );
    });

    it('should successfully geocode valid address', async () => {
      const mockResponse = {
        data: {
          results: [
            {
              formatted_address: '1600 Amphitheatre Parkway, Mountain View, CA 94043, USA',
              geometry: {
                location: {
                  lat: 37.4224764,
                  lng: -122.0842499,
                },
              },
              place_id: 'ChIJtYuu0V25j4ARwu5e4wwRYgE',
            },
          ],
        },
      };

      mockGeocode.mockResolvedValue(mockResponse);

      const result = await service.validateAndGeocodeAddress('1600 Amphitheatre Parkway, Mountain View, CA');

      expect(result).toEqual({
        latitude: 37.4224764,
        longitude: -122.0842499,
        address: '1600 Amphitheatre Parkway, Mountain View, CA 94043, USA',
        placeId: 'ChIJtYuu0V25j4ARwu5e4wwRYgE',
      });
    });

    it('should throw descriptive error when address not found', async () => {
      const mockResponse = {
        data: {
          results: [],
        },
      };

      mockGeocode.mockResolvedValue(mockResponse);

      await expect(service.validateAndGeocodeAddress('Invalid Address 12345')).rejects.toThrow(
        'Address not found. Please check the address and try again.'
      );
    });

    it('should handle Google Maps API errors gracefully', async () => {
      mockGeocode.mockRejectedValue(new Error('OVER_QUERY_LIMIT'));

      await expect(service.validateAndGeocodeAddress('123 Main St')).rejects.toThrow(
        'Service temporarily unavailable. Please try again later.'
      );
    });

    it('should handle coordinate-like addresses when API key is missing', async () => {
      // Mock config without API key
      const { config } = require('../config/config');
      config.externalApis.googleMaps.apiKey = '';

      const result = await service.validateAndGeocodeAddress('40.7128, -74.006');

      expect(result).toEqual({
        latitude: 40.7128,
        longitude: -74.006,
        address: '40.7128, -74.006',
      });

      // Restore API key
      config.externalApis.googleMaps.apiKey = 'test-api-key';
    });
  });

  describe('reverseGeocode', () => {
    it('should throw error for invalid coordinates', async () => {
      await expect(service.reverseGeocode(91, 0)).rejects.toThrow(
        'Invalid coordinates. Latitude must be between -90 and 90, longitude between -180 and 180.'
      );
    });

    it('should successfully reverse geocode valid coordinates', async () => {
      const mockResponse = {
        data: {
          results: [
            {
              formatted_address: '1600 Amphitheatre Parkway, Mountain View, CA 94043, USA',
              place_id: 'ChIJtYuu0V25j4ARwu5e4wwRYgE',
            },
          ],
        },
      };

      mockGeocode.mockResolvedValue(mockResponse);

      const result = await service.reverseGeocode(37.4224764, -122.0842499);

      expect(result).toEqual({
        latitude: 37.4224764,
        longitude: -122.0842499,
        address: '1600 Amphitheatre Parkway, Mountain View, CA 94043, USA',
        placeId: 'ChIJtYuu0V25j4ARwu5e4wwRYgE',
      });
    });

    it('should throw error when no results found', async () => {
      const mockResponse = {
        data: {
          results: [],
        },
      };

      mockGeocode.mockResolvedValue(mockResponse);

      await expect(service.reverseGeocode(0, 0)).rejects.toThrow(
        'Unable to determine address for the provided coordinates.'
      );
    });

    it('should return basic coordinates when API key is missing', async () => {
      // Mock config without API key
      const { config } = require('../config/config');
      config.externalApis.googleMaps.apiKey = '';

      const result = await service.reverseGeocode(40.7128, -74.006);

      expect(result).toEqual({
        latitude: 40.7128,
        longitude: -74.006,
        address: '40.7128, -74.006',
      });

      // Restore API key
      config.externalApis.googleMaps.apiKey = 'test-api-key';
    });
  });
});