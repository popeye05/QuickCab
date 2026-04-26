import { Router, Request, Response } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { locationValidationService } from '../services/LocationValidationService';
import { ApiResponse, Location } from '../types';
import { authMiddleware } from '../middleware/auth';
import axios from 'axios';

const router = Router();

// Nominatim API configuration
const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org';
const USER_AGENT = 'QuickCab/1.0 (contact@quickcab.com)'; // Required by Nominatim

/**
 * GET /api/locations/search
 * Search for locations using Nominatim (OpenStreetMap)
 * Public endpoint - no authentication required
 */
router.get('/search', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { q: query } = req.query;

  if (!query || typeof query !== 'string') {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_QUERY',
        message: 'Search query parameter "q" is required',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  if (query.length < 3) {
    res.status(400).json({
      success: false,
      error: {
        code: 'QUERY_TOO_SHORT',
        message: 'Search query must be at least 3 characters long',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  try {
    // Call Nominatim API
    const response = await axios.get(`${NOMINATIM_BASE_URL}/search`, {
      params: {
        q: query,
        format: 'json',
        addressdetails: 1,
        limit: 5,
        countrycodes: 'in', // Limit to India for better results
      },
      headers: {
        'User-Agent': USER_AGENT,
      },
      timeout: 5000,
    });

    // Transform Nominatim results to our Location format
    const locations: Location[] = response.data.map((item: any) => ({
      latitude: parseFloat(item.lat),
      longitude: parseFloat(item.lon),
      address: item.display_name,
      placeId: item.place_id?.toString(),
    }));
    
    res.json({
      success: true,
      data: locations,
    } as ApiResponse<Location[]>);
  } catch (error) {
    console.error('Nominatim API error:', error);
    
    // Fallback to mock data if Nominatim fails
    const mockResults: Location[] = [
      {
        latitude: 22.5726,
        longitude: 88.3639,
        address: `${query}, Kolkata, West Bengal, India`,
        placeId: `mock_place_id_${query.replace(/\s+/g, '_').toLowerCase()}_1`
      },
      {
        latitude: 22.5744,
        longitude: 88.3629,
        address: `${query} Market, Kolkata, West Bengal, India`,
        placeId: `mock_place_id_${query.replace(/\s+/g, '_').toLowerCase()}_2`
      },
      {
        latitude: 22.5756,
        longitude: 88.3619,
        address: `${query} Station, Kolkata, West Bengal, India`,
        placeId: `mock_place_id_${query.replace(/\s+/g, '_').toLowerCase()}_3`
      }
    ];
    
    res.json({
      success: true,
      data: mockResults,
    } as ApiResponse<Location[]>);
  }
}));

/**
 * GET /api/locations/reverse-geocode
 * Reverse geocode coordinates to address using Nominatim
 * Public endpoint - no authentication required
 */
router.get('/reverse-geocode', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { lat, lng } = req.query;

  if (!lat || !lng) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_COORDINATES',
        message: 'Latitude (lat) and longitude (lng) query parameters are required',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  const latitude = parseFloat(lat as string);
  const longitude = parseFloat(lng as string);

  if (isNaN(latitude) || isNaN(longitude)) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_COORDINATES',
        message: 'Latitude and longitude must be valid numbers',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  try {
    // Call Nominatim reverse geocoding API
    const response = await axios.get(`${NOMINATIM_BASE_URL}/reverse`, {
      params: {
        lat: latitude,
        lon: longitude,
        format: 'json',
        addressdetails: 1,
      },
      headers: {
        'User-Agent': USER_AGENT,
      },
      timeout: 5000,
    });

    const address = response.data.display_name || `Location near ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
    
    res.json({
      success: true,
      data: {
        address
      },
    } as ApiResponse<{ address: string }>);
  } catch (error) {
    console.error('Nominatim reverse geocoding error:', error);
    
    // Fallback to simple address format
    const mockAddress = `Location near ${latitude.toFixed(4)}, ${longitude.toFixed(4)}, India`;
    
    res.json({
      success: true,
      data: {
        address: mockAddress
      },
    } as ApiResponse<{ address: string }>);
  }
}));

/**
 * POST /api/locations/validate
 * Validates and geocodes an address
 * Requires authentication
 */
router.post('/validate', authMiddleware, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { address } = req.body;

  if (!address) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_ADDRESS',
        message: 'Address is required',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  try {
    const validatedLocation = await locationValidationService.validateAndGeocodeAddress(address);
    
    res.json({
      success: true,
      data: validatedLocation,
    } as ApiResponse<Location>);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Failed to validate address';
    
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: errorMessage,
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
  }
}));

/**
 * POST /api/locations/geocode
 * Reverse geocodes coordinates to get address information
 * Requires authentication
 */
router.post('/geocode', authMiddleware, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { latitude, longitude } = req.body;

  if (latitude === undefined || longitude === undefined) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_COORDINATES',
        message: 'Latitude and longitude are required',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_COORDINATES',
        message: 'Latitude and longitude must be numbers',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  try {
    const location = await locationValidationService.reverseGeocode(latitude, longitude);
    
    res.json({
      success: true,
      data: location,
    } as ApiResponse<Location>);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Failed to geocode coordinates';
    
    res.status(400).json({
      success: false,
      error: {
        code: 'GEOCODING_FAILED',
        message: errorMessage,
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
  }
}));

/**
 * POST /api/locations/distance
 * Calculates distance between two locations
 * Requires authentication
 */
router.post('/distance', authMiddleware, asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { location1, location2 } = req.body;

  if (!location1 || !location2) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_LOCATIONS',
        message: 'Both location1 and location2 are required',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  // Validate location objects
  if (!locationValidationService.validateLocation(location1) || 
      !locationValidationService.validateLocation(location2)) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_LOCATION_DATA',
        message: 'Invalid location data provided',
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
    return;
  }

  try {
    const distance = locationValidationService.calculateDistance(location1, location2);
    
    res.json({
      success: true,
      data: {
        distance,
        unit: 'km',
        location1,
        location2,
      },
    } as ApiResponse<{
      distance: number;
      unit: string;
      location1: Location;
      location2: Location;
    }>);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Failed to calculate distance';
    
    res.status(500).json({
      success: false,
      error: {
        code: 'DISTANCE_CALCULATION_FAILED',
        message: errorMessage,
        timestamp: new Date().toISOString(),
      },
    } as ApiResponse);
  }
}));

export default router;