import { User } from '../models/User';
import { UserProfile, UserPreferences, SavedLocation } from '../types';
import { logger } from '../utils/logger';

/**
 * User Management Service
 * Handles user profile management, preferences, and saved locations
 * Implements the UserManagementService interface from the design document
 */
export class UserManagementService {
  /**
   * Retrieves complete user profile information
   * @param userId - The user's unique identifier
   * @returns Promise<UserProfile> - Complete user profile
   * @throws Error if user not found or database error occurs
   */
  public async getUserProfile(userId: string): Promise<UserProfile> {
    try {
      logger.info('Retrieving user profile', { userId });
      
      const user = await User.findByUserId(userId);
      if (!user) {
        const error = new Error('User not found');
        logger.warn('User profile not found', { userId });
        throw error;
      }

      logger.info('User profile retrieved successfully', { userId });
      return user.toProfile();
    } catch (error) {
      logger.error('Error retrieving user profile', { error, userId });
      throw error;
    }
  }

  /**
   * Updates user preferences and settings
   * @param userId - The user's unique identifier
   * @param preferences - Partial preferences object to update
   * @returns Promise<void>
   * @throws Error if user not found or validation fails
   */
  public async updateUserPreferences(userId: string, preferences: Partial<UserPreferences>): Promise<void> {
    try {
      logger.info('Updating user preferences', { userId, preferences });
      
      const user = await User.findByUserId(userId);
      if (!user) {
        const error = new Error('User not found');
        logger.warn('User not found for preferences update', { userId });
        throw error;
      }

      // Validate preferences before updating
      this.validatePreferences(preferences);

      await user.updatePreferences(preferences);
      logger.info('User preferences updated successfully', { userId });
    } catch (error) {
      logger.error('Error updating user preferences', { error, userId });
      throw error;
    }
  }

  /**
   * Adds location to user's saved locations
   * @param userId - The user's unique identifier
   * @param location - The location to save
   * @returns Promise<void>
   * @throws Error if user not found, validation fails, or maximum locations exceeded
   */
  public async saveLocation(userId: string, location: SavedLocation): Promise<void> {
    try {
      logger.info('Saving location for user', { userId, locationName: location.name });
      
      const user = await User.findByUserId(userId);
      if (!user) {
        const error = new Error('User not found');
        logger.warn('User not found for location save', { userId });
        throw error;
      }

      // Validate location before saving
      this.validateLocation(location);

      await user.addSavedLocation(location);
      logger.info('Location saved successfully', { userId, locationName: location.name });
    } catch (error) {
      logger.error('Error saving location', { error, userId, locationName: location.name });
      throw error;
    }
  }

  /**
   * Removes a saved location from user's profile
   * @param userId - The user's unique identifier
   * @param locationName - Name of the location to remove
   * @returns Promise<void>
   * @throws Error if user not found
   */
  public async removeSavedLocation(userId: string, locationName: string): Promise<void> {
    try {
      logger.info('Removing saved location', { userId, locationName });
      
      const user = await User.findByUserId(userId);
      if (!user) {
        const error = new Error('User not found');
        logger.warn('User not found for location removal', { userId });
        throw error;
      }

      await user.removeSavedLocation(locationName);
      logger.info('Location removed successfully', { userId, locationName });
    } catch (error) {
      logger.error('Error removing saved location', { error, userId, locationName });
      throw error;
    }
  }

  /**
   * Updates user profile information (name, phone, email)
   * @param userId - The user's unique identifier
   * @param profileData - Partial profile data to update
   * @returns Promise<UserProfile> - Updated user profile
   * @throws Error if user not found or validation fails
   */
  public async updateProfile(userId: string, profileData: Partial<Pick<UserProfile, 'firstName' | 'lastName' | 'phoneNumber' | 'email'>>): Promise<UserProfile> {
    try {
      logger.info('Updating user profile', { userId, fields: Object.keys(profileData) });
      
      const user = await User.findByUserId(userId);
      if (!user) {
        const error = new Error('User not found');
        logger.warn('User not found for profile update', { userId });
        throw error;
      }

      // Update profile fields
      if (profileData.firstName !== undefined) {
        user.firstName = profileData.firstName;
      }
      if (profileData.lastName !== undefined) {
        user.lastName = profileData.lastName;
      }
      if (profileData.phoneNumber !== undefined) {
        user.phoneNumber = profileData.phoneNumber;
      }
      if (profileData.email !== undefined) {
        user.email = profileData.email;
      }

      const updatedUser = await user.save();
      logger.info('User profile updated successfully', { userId });
      return updatedUser.toProfile();
    } catch (error) {
      logger.error('Error updating user profile', { error, userId });
      throw error;
    }
  }

  /**
   * Validates user preferences data
   * @param preferences - Preferences to validate
   * @throws Error if validation fails
   */
  private validatePreferences(preferences: Partial<UserPreferences>): void {
    if (preferences.maxWaitTime !== undefined) {
      if (typeof preferences.maxWaitTime !== 'number' || preferences.maxWaitTime < 1 || preferences.maxWaitTime > 60) {
        throw new Error('Max wait time must be between 1 and 60 minutes');
      }
    }

    if (preferences.priceRange !== undefined) {
      if (!preferences.priceRange.min || !preferences.priceRange.max || 
          preferences.priceRange.min < 0 || preferences.priceRange.max < preferences.priceRange.min) {
        throw new Error('Invalid price range: min must be >= 0 and max must be >= min');
      }
    }

    if (preferences.preferredProviders !== undefined) {
      if (!Array.isArray(preferences.preferredProviders)) {
        throw new Error('Preferred providers must be an array');
      }
    }

    if (preferences.vehicleTypePreferences !== undefined) {
      if (!Array.isArray(preferences.vehicleTypePreferences)) {
        throw new Error('Vehicle type preferences must be an array');
      }
    }
  }

  /**
   * Validates saved location data
   * @param location - Location to validate
   * @throws Error if validation fails
   */
  private validateLocation(location: SavedLocation): void {
    if (!location.name || location.name.trim().length === 0) {
      throw new Error('Location name is required');
    }

    if (location.name.length > 50) {
      throw new Error('Location name must be less than 50 characters');
    }

    if (!location.location) {
      throw new Error('Location coordinates are required');
    }

    if (typeof location.location.latitude !== 'number' || 
        typeof location.location.longitude !== 'number') {
      throw new Error('Invalid location coordinates');
    }

    if (location.location.latitude < -90 || location.location.latitude > 90) {
      throw new Error('Latitude must be between -90 and 90');
    }

    if (location.location.longitude < -180 || location.location.longitude > 180) {
      throw new Error('Longitude must be between -180 and 180');
    }

    if (!location.location.address || location.location.address.trim().length === 0) {
      throw new Error('Location address is required');
    }
  }
}

// Export singleton instance
export const userManagementService = new UserManagementService();