import { Client, GeocodeRequest, GeocodeResponse, PlaceDetailsRequest } from '@googlemaps/google-maps-services-js';
import { Location } from '../types';
import { config } from '../config/config';
import { logger } from '../utils/logger';

/**
 * Location Validation Service
 * Handles address validation, geocoding, and location data processing
 * Integrates with Google Maps Geocoding API for address validation
 */
export class LocationValidationService {
  private googleMapsClient: Client;

  constructor() {
    this.googleMapsClient = new Client({});
  }

  /**
   * Validates and geocodes an address using Google Maps API
   * @param address - The address string to validate and geocode
   * @returns Promise<Location> - Validated location with coordinates
   * @throws Error if address is invalid or geocoding fails
   */
  public async validateAndGeocodeAddress(address: string): Promise<Location> {
    try {
      logger.info('Validating and geocoding address', { address });

      // Basic input validation
      if (!address || typeof address !== 'string' || address.trim().length === 0) {
        throw new Error('Address is required and must be a non-empty string');
      }

      if (address.length > 500) {
        throw new Error('Address must be less than 500 characters');
      }

      const trimmedAddress = address.trim();

      // Check if Google Maps API key is configured
      if (!config.externalApis.googleMaps.apiKey) {
        logger.warn('Google Maps API key not configured, using basic validation');
        return this.basicAddressValidation(trimmedAddress);
      }

      // Geocode the address using Google Maps API
      const geocodeRequest: GeocodeRequest = {
        params: {
          address: trimmedAddress,
          key: config.externalApis.googleMaps.apiKey,
        },
        timeout: 5000, // 5 second timeout
      };

      const response: GeocodeResponse = await this.googleMapsClient.geocode(geocodeRequest);

      if (!response.data.results || response.data.results.length === 0) {
        throw new Error('Address not found. Please check the address and try again.');
      }

      const result = response.data.results[0];
      const location: Location = {
        latitude: result.geometry.location.lat,
        longitude: result.geometry.location.lng,
        address: result.formatted_address,
        placeId: result.place_id,
      };

      logger.info('Address validated and geocoded successfully', { 
        originalAddress: address,
        validatedAddress: location.address,
        coordinates: `${location.latitude}, ${location.longitude}`
      });

      return location;
    } catch (error) {
      logger.error('Error validating and geocoding address', { error, address });
      
      // Provide more descriptive error messages
      if (error instanceof Error) {
        if (error.message.includes('ZERO_RESULTS')) {
          throw new Error('Address not found. Please check the address and try again.');
        }
        if (error.message.includes('OVER_QUERY_LIMIT')) {
          throw new Error('Service temporarily unavailable. Please try again later.');
        }
        if (error.message.includes('REQUEST_DENIED')) {
          throw new Error('Location service is currently unavailable.');
        }
        if (error.message.includes('INVALID_REQUEST')) {
          throw new Error('Invalid address format. Please provide a valid address.');
        }
        throw error;
      }
      
      throw new Error('Failed to validate address. Please try again.');
    }
  }

  /**
   * Validates location coordinates
   * @param latitude - Latitude coordinate
   * @param longitude - Longitude coordinate
   * @returns boolean - True if coordinates are valid
   */
  public validateCoordinates(latitude: number, longitude: number): boolean {
    try {
      if (typeof latitude !== 'number' || typeof longitude !== 'number') {
        return false;
      }

      if (isNaN(latitude) || isNaN(longitude)) {
        return false;
      }

      if (latitude < -90 || latitude > 90) {
        return false;
      }

      if (longitude < -180 || longitude > 180) {
        return false;
      }

      return true;
    } catch (error) {
      logger.error('Error validating coordinates', { error, latitude, longitude });
      return false;
    }
  }

  /**
   * Reverse geocodes coordinates to get address information
   * @param latitude - Latitude coordinate
   * @param longitude - Longitude coordinate
   * @returns Promise<Location> - Location with address information
   * @throws Error if coordinates are invalid or reverse geocoding fails
   */
  public async reverseGeocode(latitude: number, longitude: number): Promise<Location> {
    try {
      logger.info('Reverse geocoding coordinates', { latitude, longitude });

      // Validate coordinates
      if (!this.validateCoordinates(latitude, longitude)) {
        throw new Error('Invalid coordinates. Latitude must be between -90 and 90, longitude between -180 and 180.');
      }

      // Check if Google Maps API key is configured
      if (!config.externalApis.googleMaps.apiKey) {
        logger.warn('Google Maps API key not configured, using basic reverse geocoding');
        return {
          latitude,
          longitude,
          address: `${latitude}, ${longitude}`,
        };
      }

      // Reverse geocode using Google Maps API
      const geocodeRequest: GeocodeRequest = {
        params: {
          latlng: `${latitude},${longitude}`,
          key: config.externalApis.googleMaps.apiKey,
        } as any,
        timeout: 5000,
      };

      const response: GeocodeResponse = await this.googleMapsClient.geocode(geocodeRequest);

      if (!response.data.results || response.data.results.length === 0) {
        throw new Error('Unable to determine address for the provided coordinates.');
      }

      const result = response.data.results[0];
      const location: Location = {
        latitude,
        longitude,
        address: result.formatted_address,
        placeId: result.place_id,
      };

      logger.info('Reverse geocoding completed successfully', { 
        coordinates: `${latitude}, ${longitude}`,
        address: location.address
      });

      return location;
    } catch (error) {
      logger.error('Error reverse geocoding coordinates', { error, latitude, longitude });
      
      if (error instanceof Error) {
        if (error.message.includes('ZERO_RESULTS')) {
          throw new Error('Unable to determine address for the provided coordinates.');
        }
        if (error.message.includes('OVER_QUERY_LIMIT')) {
          throw new Error('Service temporarily unavailable. Please try again later.');
        }
        throw error;
      }
      
      throw new Error('Failed to determine address for coordinates. Please try again.');
    }
  }

  /**
   * Validates a complete Location object
   * @param location - Location object to validate
   * @returns boolean - True if location is valid
   */
  public validateLocation(location: Location): boolean {
    try {
      if (!location || typeof location !== 'object') {
        return false;
      }

      // Validate coordinates
      if (!this.validateCoordinates(location.latitude, location.longitude)) {
        return false;
      }

      // Validate address
      if (!location.address || typeof location.address !== 'string' || location.address.trim().length === 0) {
        return false;
      }

      if (location.address.length > 500) {
        return false;
      }

      // Validate placeId if provided
      if (location.placeId !== undefined) {
        if (typeof location.placeId !== 'string' || location.placeId.trim().length === 0) {
          return false;
        }
      }

      return true;
    } catch (error) {
      logger.error('Error validating location object', { error, location });
      return false;
    }
  }

  /**
   * Calculates distance between two locations using Haversine formula
   * @param location1 - First location
   * @param location2 - Second location
   * @returns number - Distance in kilometers
   */
  public calculateDistance(location1: Location, location2: Location): number {
    try {
      if (!this.validateLocation(location1) || !this.validateLocation(location2)) {
        throw new Error('Invalid location data provided for distance calculation');
      }

      const R = 6371; // Earth's radius in kilometers
      const dLat = this.toRadians(location2.latitude - location1.latitude);
      const dLon = this.toRadians(location2.longitude - location1.longitude);
      
      const a = 
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(this.toRadians(location1.latitude)) * Math.cos(this.toRadians(location2.latitude)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
      
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      const distance = R * c;

      logger.debug('Distance calculated', { 
        location1: `${location1.latitude}, ${location1.longitude}`,
        location2: `${location2.latitude}, ${location2.longitude}`,
        distance: `${distance.toFixed(2)} km`
      });

      return Math.round(distance * 100) / 100; // Round to 2 decimal places
    } catch (error) {
      logger.error('Error calculating distance', { error, location1, location2 });
      throw error;
    }
  }

  /**
   * Basic address validation without external API (fallback)
   * @param address - Address string to validate
   * @returns Location - Basic location object
   */
  private basicAddressValidation(address: string): Location {
    // Check if address looks like coordinates
    const coordPattern = /^-?\d+\.?\d*\s*,\s*-?\d+\.?\d*$/;
    if (coordPattern.test(address)) {
      const [latStr, lonStr] = address.split(',').map(s => s.trim());
      const latitude = parseFloat(latStr);
      const longitude = parseFloat(lonStr);
      
      if (this.validateCoordinates(latitude, longitude)) {
        return {
          latitude,
          longitude,
          address: `${latitude}, ${longitude}`,
        };
      }
    }

    // For regular addresses, we can't provide coordinates without geocoding
    // Return a basic validation error
    throw new Error('Address validation requires location services. Please enable location services or provide coordinates.');
  }

  /**
   * Converts degrees to radians
   * @param degrees - Degrees to convert
   * @returns number - Radians
   */
  private toRadians(degrees: number): number {
    return degrees * (Math.PI / 180);
  }
}

// Export singleton instance
export const locationValidationService = new LocationValidationService();