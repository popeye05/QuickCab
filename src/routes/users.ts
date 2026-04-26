import express, { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { userManagementService } from '../services/UserManagementService';
import { CustomError } from '../middleware/errorHandler';
import { logger } from '../utils/logger';
import { SavedLocation, UserProfile, ApiResponse } from '../types';

const router = express.Router();

/**
 * GET /api/users/profile
 * Retrieves the authenticated user's complete profile information
 */
router.get('/profile', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.userId) {
      throw new CustomError('User not authenticated', 401, 'UNAUTHORIZED');
    }

    logger.info('Retrieving user profile', { userId: req.user.userId });

    const userProfile = await userManagementService.getUserProfile(req.user.userId);

    // Remove password hash from response for security
    const { passwordHash, ...safeProfile } = userProfile;

    const response: ApiResponse<Omit<UserProfile, 'passwordHash'>> = {
      success: true,
      data: safeProfile,
    };

    res.status(200).json(response);
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/users/profile
 * Updates the authenticated user's profile information
 * Accepts: firstName, lastName, phoneNumber, email, preferences
 */
router.put('/profile', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.userId) {
      throw new CustomError('User not authenticated', 401, 'UNAUTHORIZED');
    }

    const { firstName, lastName, phoneNumber, email, preferences } = req.body;

    logger.info('Updating user profile', { 
      userId: req.user.userId,
      fields: Object.keys(req.body),
    });

    // Update basic profile information if provided
    if (firstName !== undefined || lastName !== undefined || phoneNumber !== undefined || email !== undefined) {
      const profileData: any = {};
      if (firstName !== undefined) profileData.firstName = firstName;
      if (lastName !== undefined) profileData.lastName = lastName;
      if (phoneNumber !== undefined) profileData.phoneNumber = phoneNumber;
      if (email !== undefined) profileData.email = email;

      await userManagementService.updateProfile(req.user.userId, profileData);
    }

    // Update preferences if provided
    if (preferences !== undefined) {
      await userManagementService.updateUserPreferences(req.user.userId, preferences);
    }

    // Get updated profile
    const updatedProfile = await userManagementService.getUserProfile(req.user.userId);
    const { passwordHash, ...safeProfile } = updatedProfile;

    const response: ApiResponse<Omit<UserProfile, 'passwordHash'>> = {
      success: true,
      data: safeProfile,
    };

    res.status(200).json(response);
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/users/locations
 * Adds a new saved location to the user's profile
 */
router.post('/locations', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.userId) {
      throw new CustomError('User not authenticated', 401, 'UNAUTHORIZED');
    }

    const { name, location } = req.body;

    // Validate required fields
    if (!name || !location) {
      throw new CustomError(
        'Missing required fields: name and location are required',
        400,
        'MISSING_FIELDS'
      );
    }

    if (!location.latitude || !location.longitude || !location.address) {
      throw new CustomError(
        'Location must include latitude, longitude, and address',
        400,
        'INVALID_LOCATION'
      );
    }

    const savedLocation: SavedLocation = {
      name: name.trim(),
      location: {
        latitude: parseFloat(location.latitude),
        longitude: parseFloat(location.longitude),
        address: location.address.trim(),
        placeId: location.placeId,
      },
    };

    logger.info('Saving location for user', { 
      userId: req.user.userId,
      locationName: savedLocation.name,
    });

    await userManagementService.saveLocation(req.user.userId, savedLocation);

    // Get updated profile to return current saved locations
    const updatedProfile = await userManagementService.getUserProfile(req.user.userId);

    const response: ApiResponse<SavedLocation[]> = {
      success: true,
      data: updatedProfile.savedLocations,
    };

    res.status(201).json(response);
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/users/locations/:locationName
 * Removes a saved location from the user's profile
 */
router.delete('/locations/:locationName', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.userId) {
      throw new CustomError('User not authenticated', 401, 'UNAUTHORIZED');
    }

    const { locationName } = req.params;

    if (!locationName) {
      throw new CustomError('Location name is required', 400, 'MISSING_LOCATION_NAME');
    }

    logger.info('Removing saved location', { 
      userId: req.user.userId,
      locationName: decodeURIComponent(locationName),
    });

    await userManagementService.removeSavedLocation(req.user.userId, decodeURIComponent(locationName));

    // Get updated profile to return current saved locations
    const updatedProfile = await userManagementService.getUserProfile(req.user.userId);

    const response: ApiResponse<SavedLocation[]> = {
      success: true,
      data: updatedProfile.savedLocations,
    };

    res.status(200).json(response);
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/users/history
 * Retrieves the user's ride comparison history
 * Note: This is a placeholder implementation as ride history functionality
 * will be implemented in later tasks when the ride comparison system is built
 */
router.get('/history', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.userId) {
      throw new CustomError('User not authenticated', 401, 'UNAUTHORIZED');
    }

    logger.info('Retrieving user ride history', { userId: req.user.userId });

    // TODO: Implement actual ride history retrieval when ride system is implemented
    // For now, return empty array as placeholder
    const response: ApiResponse<any[]> = {
      success: true,
      data: [],
    };

    res.status(200).json(response);
  } catch (error) {
    next(error);
  }
});

export default router;