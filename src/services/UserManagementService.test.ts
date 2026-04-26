import { UserManagementService } from './UserManagementService';
import { User } from '../models/User';
import { UserPreferences, SavedLocation, SortCriteria, VehicleType } from '../types';

// Mock the User model
jest.mock('../models/User');
jest.mock('../utils/logger');

describe('UserManagementService', () => {
  let userManagementService: UserManagementService;
  let mockUser: any;

  beforeEach(() => {
    userManagementService = new UserManagementService();
    
    // Create a mock user instance
    mockUser = {
      userId: 'user_123',
      email: 'test@example.com',
      firstName: 'John',
      lastName: 'Doe',
      phoneNumber: '+1234567890',
      preferences: {
        preferredProviders: ['uber', 'ola'],
        defaultSortCriteria: SortCriteria.PRICE,
        maxWaitTime: 15,
        priceRange: { min: 0, max: 1000 },
        vehicleTypePreferences: [VehicleType.ECONOMY],
      },
      savedLocations: [],
      toProfile: jest.fn(),
      updatePreferences: jest.fn(),
      addSavedLocation: jest.fn(),
      removeSavedLocation: jest.fn(),
      save: jest.fn(),
    };

    // Mock static methods
    (User.findByUserId as jest.Mock) = jest.fn();
    (User.findById as jest.Mock) = jest.fn();
    (User.findByEmail as jest.Mock) = jest.fn();

    jest.clearAllMocks();
  });

  describe('getUserProfile', () => {
    it('should return user profile when user exists', async () => {
      const expectedProfile = {
        userId: 'user_123',
        email: 'test@example.com',
        passwordHash: 'hashed_password',
        firstName: 'John',
        lastName: 'Doe',
        phoneNumber: '+1234567890',
        preferences: mockUser.preferences,
        savedLocations: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);
      mockUser.toProfile.mockReturnValue(expectedProfile);

      const result = await userManagementService.getUserProfile('user_123');

      expect(User.findByUserId).toHaveBeenCalledWith('user_123');
      expect(mockUser.toProfile).toHaveBeenCalled();
      expect(result).toEqual(expectedProfile);
    });

    it('should throw error when user not found', async () => {
      (User.findByUserId as jest.Mock).mockResolvedValue(null);

      await expect(userManagementService.getUserProfile('nonexistent'))
        .rejects.toThrow('User not found');

      expect(User.findByUserId).toHaveBeenCalledWith('nonexistent');
    });

    it('should handle database errors', async () => {
      const dbError = new Error('Database connection failed');
      (User.findByUserId as jest.Mock).mockRejectedValue(dbError);

      await expect(userManagementService.getUserProfile('user_123'))
        .rejects.toThrow('Database connection failed');
    });
  });

  describe('updateUserPreferences', () => {
    it('should update user preferences successfully', async () => {
      const newPreferences: Partial<UserPreferences> = {
        maxWaitTime: 20,
        preferredProviders: ['uber'],
      };

      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);
      mockUser.updatePreferences.mockResolvedValue(mockUser);

      await userManagementService.updateUserPreferences('user_123', newPreferences);

      expect(User.findByUserId).toHaveBeenCalledWith('user_123');
      expect(mockUser.updatePreferences).toHaveBeenCalledWith(newPreferences);
    });

    it('should throw error when user not found', async () => {
      (User.findByUserId as jest.Mock).mockResolvedValue(null);

      await expect(userManagementService.updateUserPreferences('nonexistent', {}))
        .rejects.toThrow('User not found');
    });

    it('should validate maxWaitTime', async () => {
      const invalidPreferences = { maxWaitTime: -1 };

      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);

      await expect(userManagementService.updateUserPreferences('user_123', invalidPreferences))
        .rejects.toThrow('Max wait time must be between 1 and 60 minutes');
    });

    it('should validate price range', async () => {
      const invalidPreferences = { 
        priceRange: { min: 100, max: 50 } 
      };

      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);

      await expect(userManagementService.updateUserPreferences('user_123', invalidPreferences))
        .rejects.toThrow('Invalid price range: min must be >= 0 and max must be >= min');
    });

    it('should validate preferred providers array', async () => {
      const invalidPreferences = { 
        preferredProviders: 'not-an-array' as any 
      };

      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);

      await expect(userManagementService.updateUserPreferences('user_123', invalidPreferences))
        .rejects.toThrow('Preferred providers must be an array');
    });
  });

  describe('saveLocation', () => {
    const validLocation: SavedLocation = {
      name: 'Home',
      location: {
        latitude: 40.7128,
        longitude: -74.0060,
        address: '123 Main St, New York, NY',
        placeId: 'place_123',
      },
    };

    it('should save location successfully', async () => {
      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);
      mockUser.addSavedLocation.mockResolvedValue(mockUser);

      await userManagementService.saveLocation('user_123', validLocation);

      expect(User.findByUserId).toHaveBeenCalledWith('user_123');
      expect(mockUser.addSavedLocation).toHaveBeenCalledWith(validLocation);
    });

    it('should throw error when user not found', async () => {
      (User.findByUserId as jest.Mock).mockResolvedValue(null);

      await expect(userManagementService.saveLocation('nonexistent', validLocation))
        .rejects.toThrow('User not found');
    });

    it('should validate location name', async () => {
      const invalidLocation = { ...validLocation, name: '' };
      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);

      await expect(userManagementService.saveLocation('user_123', invalidLocation))
        .rejects.toThrow('Location name is required');
    });

    it('should validate location name length', async () => {
      const invalidLocation = { 
        ...validLocation, 
        name: 'a'.repeat(51) 
      };
      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);

      await expect(userManagementService.saveLocation('user_123', invalidLocation))
        .rejects.toThrow('Location name must be less than 50 characters');
    });

    it('should validate latitude range', async () => {
      const invalidLocation = {
        ...validLocation,
        location: { ...validLocation.location, latitude: 91 },
      };
      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);

      await expect(userManagementService.saveLocation('user_123', invalidLocation))
        .rejects.toThrow('Latitude must be between -90 and 90');
    });

    it('should validate longitude range', async () => {
      const invalidLocation = {
        ...validLocation,
        location: { ...validLocation.location, longitude: 181 },
      };
      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);

      await expect(userManagementService.saveLocation('user_123', invalidLocation))
        .rejects.toThrow('Longitude must be between -180 and 180');
    });

    it('should validate address is provided', async () => {
      const invalidLocation = {
        ...validLocation,
        location: { ...validLocation.location, address: '' },
      };
      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);

      await expect(userManagementService.saveLocation('user_123', invalidLocation))
        .rejects.toThrow('Location address is required');
    });
  });

  describe('removeSavedLocation', () => {
    it('should remove saved location successfully', async () => {
      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);
      mockUser.removeSavedLocation.mockResolvedValue(mockUser);

      await userManagementService.removeSavedLocation('user_123', 'Home');

      expect(User.findByUserId).toHaveBeenCalledWith('user_123');
      expect(mockUser.removeSavedLocation).toHaveBeenCalledWith('Home');
    });

    it('should throw error when user not found', async () => {
      (User.findByUserId as jest.Mock).mockResolvedValue(null);

      await expect(userManagementService.removeSavedLocation('nonexistent', 'Home'))
        .rejects.toThrow('User not found');
    });
  });

  describe('updateProfile', () => {
    it('should update profile fields successfully', async () => {
      const profileData = {
        firstName: 'Jane',
        lastName: 'Smith',
        phoneNumber: '+9876543210',
      };

      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);
      mockUser.save.mockResolvedValue(mockUser);

      await userManagementService.updateProfile('user_123', profileData);

      expect(User.findByUserId).toHaveBeenCalledWith('user_123');
      expect(mockUser.firstName).toBe('Jane');
      expect(mockUser.lastName).toBe('Smith');
      expect(mockUser.phoneNumber).toBe('+9876543210');
      expect(mockUser.save).toHaveBeenCalled();
    });

    it('should throw error when user not found', async () => {
      (User.findByUserId as jest.Mock).mockResolvedValue(null);

      await expect(userManagementService.updateProfile('nonexistent', {}))
        .rejects.toThrow('User not found');
    });

    it('should only update provided fields', async () => {
      const profileData = { firstName: 'Jane' };
      const originalLastName = mockUser.lastName;

      (User.findByUserId as jest.Mock).mockResolvedValue(mockUser);
      mockUser.save.mockResolvedValue(mockUser);

      await userManagementService.updateProfile('user_123', profileData);

      expect(mockUser.firstName).toBe('Jane');
      expect(mockUser.lastName).toBe(originalLastName); // Should remain unchanged
    });
  });
});