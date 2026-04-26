import request from 'supertest';
import express from 'express';
import { authMiddleware } from '../middleware/auth';
import { errorHandler } from '../middleware/errorHandler';
import userRoutes from './users';
import { userManagementService } from '../services/UserManagementService';
import { UserProfile, SavedLocation, SortCriteria, VehicleType } from '../types';

// Mock the UserManagementService
jest.mock('../services/UserManagementService');
jest.mock('../utils/logger');

const app = express();
app.use(express.json());

// Mock auth middleware to inject user info
app.use((req: any, res, next) => {
  req.user = {
    userId: 'test_user_123',
    email: 'test@example.com',
  };
  next();
});

app.use('/api/users', userRoutes);
app.use(errorHandler);

describe('User Management API Endpoints', () => {
  const mockUserProfile: UserProfile = {
    userId: 'test_user_123',
    email: 'test@example.com',
    passwordHash: 'hashed_password',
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
    savedLocations: [
      {
        name: 'Home',
        location: {
          latitude: 40.7128,
          longitude: -74.0060,
          address: '123 Main St, New York, NY',
          placeId: 'place_123',
        },
      },
    ],
    createdAt: new Date('2023-01-01'),
    updatedAt: new Date('2023-01-01'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('GET /api/users/profile', () => {
    it('should return user profile without password hash', async () => {
      (userManagementService.getUserProfile as jest.Mock).mockResolvedValue(mockUserProfile);

      const response = await request(app)
        .get('/api/users/profile')
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toEqual({
        userId: mockUserProfile.userId,
        email: mockUserProfile.email,
        firstName: mockUserProfile.firstName,
        lastName: mockUserProfile.lastName,
        phoneNumber: mockUserProfile.phoneNumber,
        preferences: mockUserProfile.preferences,
        savedLocations: mockUserProfile.savedLocations,
        createdAt: mockUserProfile.createdAt.toISOString(),
        updatedAt: mockUserProfile.updatedAt.toISOString(),
      });
      expect(response.body.data.passwordHash).toBeUndefined();
      expect(userManagementService.getUserProfile).toHaveBeenCalledWith('test_user_123');
    });

    it('should handle service errors', async () => {
      (userManagementService.getUserProfile as jest.Mock).mockRejectedValue(
        new Error('User not found')
      );

      const response = await request(app)
        .get('/api/users/profile')
        .expect(500);

      expect(response.body.success).toBe(false);
    });
  });

  describe('PUT /api/users/profile', () => {
    it('should update profile information successfully', async () => {
      const updateData = {
        firstName: 'Jane',
        lastName: 'Smith',
        phoneNumber: '+9876543210',
      };

      const updatedProfile = { ...mockUserProfile, ...updateData };

      (userManagementService.updateProfile as jest.Mock).mockResolvedValue(updatedProfile);
      (userManagementService.getUserProfile as jest.Mock).mockResolvedValue(updatedProfile);

      const response = await request(app)
        .put('/api/users/profile')
        .send(updateData)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.firstName).toBe('Jane');
      expect(response.body.data.lastName).toBe('Smith');
      expect(response.body.data.phoneNumber).toBe('+9876543210');
      expect(userManagementService.updateProfile).toHaveBeenCalledWith('test_user_123', updateData);
    });

    it('should update preferences successfully', async () => {
      const preferencesUpdate = {
        preferences: {
          maxWaitTime: 20,
          preferredProviders: ['uber'],
        },
      };

      const updatedProfile = {
        ...mockUserProfile,
        preferences: { ...mockUserProfile.preferences, ...preferencesUpdate.preferences },
      };

      (userManagementService.updateUserPreferences as jest.Mock).mockResolvedValue(undefined);
      (userManagementService.getUserProfile as jest.Mock).mockResolvedValue(updatedProfile);

      const response = await request(app)
        .put('/api/users/profile')
        .send(preferencesUpdate)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(userManagementService.updateUserPreferences).toHaveBeenCalledWith(
        'test_user_123',
        preferencesUpdate.preferences
      );
    });

    it('should update both profile and preferences', async () => {
      const updateData = {
        firstName: 'Jane',
        preferences: {
          maxWaitTime: 25,
        },
      };

      const updatedProfile = {
        ...mockUserProfile,
        firstName: 'Jane',
        preferences: { ...mockUserProfile.preferences, maxWaitTime: 25 },
      };

      (userManagementService.updateProfile as jest.Mock).mockResolvedValue(updatedProfile);
      (userManagementService.updateUserPreferences as jest.Mock).mockResolvedValue(undefined);
      (userManagementService.getUserProfile as jest.Mock).mockResolvedValue(updatedProfile);

      const response = await request(app)
        .put('/api/users/profile')
        .send(updateData)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(userManagementService.updateProfile).toHaveBeenCalledWith('test_user_123', {
        firstName: 'Jane',
      });
      expect(userManagementService.updateUserPreferences).toHaveBeenCalledWith('test_user_123', {
        maxWaitTime: 25,
      });
    });

    it('should handle validation errors', async () => {
      (userManagementService.updateProfile as jest.Mock).mockRejectedValue(
        new Error('Invalid phone number format')
      );

      const response = await request(app)
        .put('/api/users/profile')
        .send({ phoneNumber: 'invalid' })
        .expect(500);

      expect(response.body.success).toBe(false);
    });
  });

  describe('POST /api/users/locations', () => {
    const validLocation = {
      name: 'Work',
      location: {
        latitude: 40.7589,
        longitude: -73.9851,
        address: '456 Business Ave, New York, NY',
        placeId: 'place_456',
      },
    };

    it('should save location successfully', async () => {
      const updatedProfile = {
        ...mockUserProfile,
        savedLocations: [...mockUserProfile.savedLocations, validLocation],
      };

      (userManagementService.saveLocation as jest.Mock).mockResolvedValue(undefined);
      (userManagementService.getUserProfile as jest.Mock).mockResolvedValue(updatedProfile);

      const response = await request(app)
        .post('/api/users/locations')
        .send(validLocation)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.data[1]).toEqual(validLocation);
      expect(userManagementService.saveLocation).toHaveBeenCalledWith('test_user_123', {
        name: 'Work',
        location: {
          latitude: 40.7589,
          longitude: -73.9851,
          address: '456 Business Ave, New York, NY',
          placeId: 'place_456',
        },
      });
    });

    it('should validate required fields', async () => {
      const response = await request(app)
        .post('/api/users/locations')
        .send({ name: 'Work' })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('MISSING_FIELDS');
    });

    it('should validate location coordinates', async () => {
      const invalidLocation = {
        name: 'Work',
        location: {
          address: '456 Business Ave, New York, NY',
        },
      };

      const response = await request(app)
        .post('/api/users/locations')
        .send(invalidLocation)
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('INVALID_LOCATION');
    });

    it('should handle service validation errors', async () => {
      (userManagementService.saveLocation as jest.Mock).mockRejectedValue(
        new Error('Location name must be less than 50 characters')
      );

      const response = await request(app)
        .post('/api/users/locations')
        .send(validLocation)
        .expect(500);

      expect(response.body.success).toBe(false);
    });

    it('should trim whitespace from name and address', async () => {
      const locationWithWhitespace = {
        name: '  Work  ',
        location: {
          latitude: 40.7589,
          longitude: -73.9851,
          address: '  456 Business Ave, New York, NY  ',
        },
      };

      const updatedProfile = {
        ...mockUserProfile,
        savedLocations: [...mockUserProfile.savedLocations],
      };

      (userManagementService.saveLocation as jest.Mock).mockResolvedValue(undefined);
      (userManagementService.getUserProfile as jest.Mock).mockResolvedValue(updatedProfile);

      await request(app)
        .post('/api/users/locations')
        .send(locationWithWhitespace)
        .expect(201);

      expect(userManagementService.saveLocation).toHaveBeenCalledWith('test_user_123', {
        name: 'Work',
        location: {
          latitude: 40.7589,
          longitude: -73.9851,
          address: '456 Business Ave, New York, NY',
          placeId: undefined,
        },
      });
    });
  });

  describe('DELETE /api/users/locations/:locationName', () => {
    it('should remove saved location successfully', async () => {
      const updatedProfile = {
        ...mockUserProfile,
        savedLocations: [], // Location removed
      };

      (userManagementService.removeSavedLocation as jest.Mock).mockResolvedValue(undefined);
      (userManagementService.getUserProfile as jest.Mock).mockResolvedValue(updatedProfile);

      const response = await request(app)
        .delete('/api/users/locations/Home')
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveLength(0);
      expect(userManagementService.removeSavedLocation).toHaveBeenCalledWith('test_user_123', 'Home');
    });

    it('should handle URL encoded location names', async () => {
      const updatedProfile = {
        ...mockUserProfile,
        savedLocations: [],
      };

      (userManagementService.removeSavedLocation as jest.Mock).mockResolvedValue(undefined);
      (userManagementService.getUserProfile as jest.Mock).mockResolvedValue(updatedProfile);

      const response = await request(app)
        .delete('/api/users/locations/My%20Home')
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(userManagementService.removeSavedLocation).toHaveBeenCalledWith('test_user_123', 'My Home');
    });

    it('should handle service errors', async () => {
      (userManagementService.removeSavedLocation as jest.Mock).mockRejectedValue(
        new Error('Location not found')
      );

      const response = await request(app)
        .delete('/api/users/locations/NonExistent')
        .expect(500);

      expect(response.body.success).toBe(false);
    });
  });

  describe('GET /api/users/history', () => {
    it('should return empty history array (placeholder)', async () => {
      const response = await request(app)
        .get('/api/users/history')
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toEqual([]);
    });
  });
});

// Test authentication middleware integration
describe('User Routes Authentication', () => {
  const appWithoutAuth = express();
  appWithoutAuth.use(express.json());
  appWithoutAuth.use('/api/users', userRoutes);
  appWithoutAuth.use(errorHandler);

  it('should require authentication for all endpoints', async () => {
    // Test each endpoint without authentication
    await request(appWithoutAuth).get('/api/users/profile').expect(401);
    await request(appWithoutAuth).put('/api/users/profile').expect(401);
    await request(appWithoutAuth).post('/api/users/locations').expect(401);
    await request(appWithoutAuth).delete('/api/users/locations/Home').expect(401);
    await request(appWithoutAuth).get('/api/users/history').expect(401);
  });
});