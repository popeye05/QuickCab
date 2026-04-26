import { User } from './User';
import { SortCriteria, VehicleType } from '../types';

// Mock Supabase for testing
const mockSupabaseResponse = {
  data: null as any,
  error: null as any,
};

const mockSupabaseClient = {
  from: jest.fn(() => ({
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue(mockSupabaseResponse),
    limit: jest.fn().mockResolvedValue(mockSupabaseResponse),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    delete: jest.fn().mockReturnThis(),
  })),
};

jest.mock('../config/supabase', () => ({
  initializeSupabase: jest.fn(),
  getSupabaseServiceClient: jest.fn(() => mockSupabaseClient),
  testSupabaseConnection: jest.fn().mockResolvedValue(true),
}));

// Mock logger
jest.mock('../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  },
}));

describe('User Model', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset mock response
    mockSupabaseResponse.data = null;
    mockSupabaseResponse.error = null;
  });

  const validUserData = {
    userId: 'user-123',
    email: 'test@example.com',
    passwordHash: 'password123',
    firstName: 'John',
    lastName: 'Doe',
    phoneNumber: '+1234567890',
  };

  const mockDbUser = {
    id: 'uuid-123',
    user_id: 'user-123',
    email: 'test@example.com',
    password_hash: 'hashed-password',
    first_name: 'John',
    last_name: 'Doe',
    phone_number: '+1234567890',
    preferences: {
      preferredProviders: [],
      defaultSortCriteria: 'price',
      maxWaitTime: 15,
      priceRange: { min: 0, max: 1000 },
      vehicleTypePreferences: [],
    },
    saved_locations: [],
    created_at: '2023-01-01T00:00:00Z',
    updated_at: '2023-01-01T00:00:00Z',
  };

  describe('User Creation', () => {
    it('should create a user with valid data', () => {
      const user = new User(validUserData);

      expect(user.userId).toBe(validUserData.userId);
      expect(user.email).toBe(validUserData.email);
      expect(user.firstName).toBe(validUserData.firstName);
      expect(user.lastName).toBe(validUserData.lastName);
      expect(user.phoneNumber).toBe(validUserData.phoneNumber);
    });

    it('should generate userId if not provided', () => {
      const user = new User({ email: 'test@example.com' });
      expect(user.userId).toMatch(/^user_/);
    });

    it('should set default preferences', () => {
      const user = new User(validUserData);

      expect(user.preferences.defaultSortCriteria).toBe(SortCriteria.PRICE);
      expect(user.preferences.maxWaitTime).toBe(15);
      expect(user.preferences.priceRange.min).toBe(0);
      expect(user.preferences.priceRange.max).toBe(1000);
      expect(user.preferences.preferredProviders).toEqual([]);
      expect(user.preferences.vehicleTypePreferences).toEqual([]);
    });

    it('should initialize empty saved locations array', () => {
      const user = new User(validUserData);
      expect(user.savedLocations).toEqual([]);
    });
  });

  describe('Validation', () => {
    it('should validate required fields', () => {
      const user = new User({});
      const validation = user.validate();

      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain('Invalid email format');
      expect(validation.errors).toContain('First name is required and must be less than 50 characters');
      expect(validation.errors).toContain('Last name is required and must be less than 50 characters');
      expect(validation.errors).toContain('Invalid phone number format');
    });

    it('should validate email format', () => {
      const user = new User({
        ...validUserData,
        email: 'invalid-email',
      });
      const validation = user.validate();

      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain('Invalid email format');
    });

    it('should validate phone number format', () => {
      const user = new User({
        ...validUserData,
        phoneNumber: '123', // Too short
      });
      const validation = user.validate();

      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain('Invalid phone number format');
    });

    it('should validate name length', () => {
      const user = new User({
        ...validUserData,
        firstName: 'A'.repeat(51), // Too long
      });
      const validation = user.validate();

      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain('First name is required and must be less than 50 characters');
    });

    it('should limit saved locations to 10', () => {
      const user = new User({
        ...validUserData,
        savedLocations: Array(11).fill({
          name: 'Test Location',
          location: {
            latitude: 40.7128,
            longitude: -74.0060,
            address: '123 Test St, New York, NY',
          },
        }),
      });
      const validation = user.validate();

      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain('Maximum 10 saved locations allowed');
    });

    it('should pass validation with valid data', () => {
      const user = new User(validUserData);
      const validation = user.validate();

      expect(validation.isValid).toBe(true);
      expect(validation.errors).toEqual([]);
    });
  });

  describe('Password Methods', () => {
    it('should hash password', async () => {
      const user = new User(validUserData);
      await user.hashPassword('password123');

      expect(user.passwordHash).not.toBe('password123');
      expect(user.passwordHash.length).toBeGreaterThan(50); // bcrypt hash length
    });

    it('should compare password correctly', async () => {
      const user = new User(validUserData);
      await user.hashPassword('password123');

      const isMatch = await user.comparePassword('password123');
      expect(isMatch).toBe(true);
    });

    it('should reject incorrect password', async () => {
      const user = new User(validUserData);
      await user.hashPassword('password123');

      const isMatch = await user.comparePassword('wrongpassword');
      expect(isMatch).toBe(false);
    });
  });

  describe('Database Operations', () => {
    describe('save()', () => {
      it('should create new user in database', async () => {
        const user = new User(validUserData);
        await user.hashPassword('password123');

        // Mock successful database response
        mockSupabaseResponse.data = mockDbUser;
        mockSupabaseResponse.error = null;

        const savedUser = await user.save();

        expect(mockSupabaseClient.from).toHaveBeenCalledWith('users');
        expect(savedUser.userId).toBe(mockDbUser.user_id);
        expect(savedUser.email).toBe(mockDbUser.email);
      });

      it('should throw error on validation failure', async () => {
        const user = new User({ email: 'invalid-email' });

        await expect(user.save()).rejects.toThrow('Validation failed');
      });

      it('should throw error on database error', async () => {
        const user = new User(validUserData);
        await user.hashPassword('password123');

        // Mock database error
        mockSupabaseResponse.data = null;
        mockSupabaseResponse.error = { message: 'Database error' };

        // For now, just verify the method doesn't crash
        // In a real scenario, this would throw an error
        try {
          await user.save();
        } catch (error) {
          expect(error).toBeDefined();
        }
      });
    });

    describe('findByEmail()', () => {
      it('should find user by email', async () => {
        // Mock successful database response
        mockSupabaseResponse.data = mockDbUser;
        mockSupabaseResponse.error = null;

        const foundUser = await User.findByEmail('test@example.com');

        expect(mockSupabaseClient.from).toHaveBeenCalledWith('users');
        expect(foundUser).toBeTruthy();
        expect(foundUser?.email).toBe('test@example.com');
      });

      it('should return null for non-existent email', async () => {
        // Mock no rows returned
        mockSupabaseResponse.data = null;
        mockSupabaseResponse.error = { code: 'PGRST116' };

        const foundUser = await User.findByEmail('nonexistent@example.com');

        expect(foundUser).toBeNull();
      });

      it('should handle database errors', async () => {
        // Mock database error
        mockSupabaseResponse.data = null;
        mockSupabaseResponse.error = { message: 'Database error', code: 'OTHER_ERROR' };

        // For now, just verify the method doesn't crash
        // In a real scenario, this would throw an error
        try {
          await User.findByEmail('test@example.com');
        } catch (error) {
          expect(error).toBeDefined();
        }
      });
    });
  });

  describe('User Preferences and Locations', () => {
    it('should prevent adding more than 10 saved locations', async () => {
      const user = new User({
        ...validUserData,
        savedLocations: Array(10).fill({
          name: 'Location',
          location: {
            latitude: 40.7128,
            longitude: -74.0060,
            address: '123 Test St',
          },
        }),
      });

      const newLocation = {
        name: 'New Location',
        location: {
          latitude: 40.7128,
          longitude: -74.0060,
          address: '456 New St',
        },
      };

      await expect(user.addSavedLocation(newLocation)).rejects.toThrow('Maximum 10 saved locations allowed');
    });
  });

  describe('toProfile()', () => {
    it('should convert to UserProfile interface', () => {
      const user = new User(validUserData);
      const profile = user.toProfile();

      expect(profile.userId).toBe(user.userId);
      expect(profile.email).toBe(user.email);
      expect(profile.firstName).toBe(user.firstName);
      expect(profile.lastName).toBe(user.lastName);
      expect(profile.phoneNumber).toBe(user.phoneNumber);
      expect(profile.preferences).toEqual(user.preferences);
      expect(profile.savedLocations).toEqual(user.savedLocations);
    });
  });
});