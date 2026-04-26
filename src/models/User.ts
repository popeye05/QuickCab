import bcrypt from 'bcryptjs';
import { getSupabaseServiceClient } from '../config/supabase';
import { UserProfile, UserPreferences, SavedLocation, SortCriteria, VehicleType } from '../types';
import { logger } from '../utils/logger';
import { getQueryMonitoringService } from '../services/QueryMonitoringService';

// Type for database row
interface UserRow {
  id: string;
  user_id: string;
  email: string;
  password_hash: string;
  first_name: string;
  last_name: string;
  phone_number: string;
  preferences: any;
  saved_locations: any[];
  created_at: string;
  updated_at: string;
}

export class User {
  public id?: string;
  public userId: string;
  public email: string;
  public passwordHash: string;
  public firstName: string;
  public lastName: string;
  public phoneNumber: string;
  public preferences: UserPreferences;
  public savedLocations: SavedLocation[];
  public createdAt?: Date;
  public updatedAt?: Date;

  private static queryMonitor: any = null;

  private static getQueryMonitor() {
    if (!this.queryMonitor) {
      try {
        this.queryMonitor = getQueryMonitoringService();
      } catch (error) {
        // Fallback if service is not available
        this.queryMonitor = null;
      }
    }
    return this.queryMonitor;
  }

  constructor(data: Partial<UserProfile>) {
    this.userId = data.userId || this.generateUserId();
    this.email = data.email || '';
    this.passwordHash = data.passwordHash || '';
    this.firstName = data.firstName || '';
    this.lastName = data.lastName || '';
    this.phoneNumber = data.phoneNumber || '';
    this.preferences = data.preferences || this.getDefaultPreferences();
    this.savedLocations = data.savedLocations || [];
    this.createdAt = data.createdAt;
    this.updatedAt = data.updatedAt;
  }

  private generateUserId(): string {
    return `user_${Math.random().toString(36).substr(2, 16)}`;
  }

  private getDefaultPreferences(): UserPreferences {
    return {
      preferredProviders: [],
      defaultSortCriteria: SortCriteria.PRICE,
      maxWaitTime: 15,
      priceRange: { min: 0, max: 1000 },
      vehicleTypePreferences: [],
    };
  }

  // Hash password before saving
  public async hashPassword(password: string): Promise<void> {
    const saltRounds = 12;
    const salt = await bcrypt.genSalt(saltRounds);
    this.passwordHash = await bcrypt.hash(password, salt);
  }

  // Compare password
  public async comparePassword(candidatePassword: string): Promise<boolean> {
    return bcrypt.compare(candidatePassword, this.passwordHash);
  }

  // Validate user data
  public validate(): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!this.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email)) {
      errors.push('Invalid email format');
    }

    if (!this.firstName || this.firstName.length > 50) {
      errors.push('First name is required and must be less than 50 characters');
    }

    if (!this.lastName || this.lastName.length > 50) {
      errors.push('Last name is required and must be less than 50 characters');
    }

    if (!this.phoneNumber || !/^\+?[\d\s\-\(\)]{10,15}$/.test(this.phoneNumber)) {
      errors.push('Invalid phone number format');
    }

    if (this.savedLocations.length > 10) {
      errors.push('Maximum 10 saved locations allowed');
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  // Convert to database format
  private toDbFormat(): any {
    return {
      user_id: this.userId,
      email: this.email.toLowerCase(),
      password_hash: this.passwordHash,
      first_name: this.firstName,
      last_name: this.lastName,
      phone_number: this.phoneNumber,
      preferences: {
        preferredProviders: this.preferences.preferredProviders,
        defaultSortCriteria: this.preferences.defaultSortCriteria,
        maxWaitTime: this.preferences.maxWaitTime,
        priceRange: this.preferences.priceRange,
        vehicleTypePreferences: this.preferences.vehicleTypePreferences,
      },
      saved_locations: this.savedLocations.map(loc => ({
        name: loc.name,
        location: {
          latitude: loc.location.latitude,
          longitude: loc.location.longitude,
          address: loc.location.address,
          placeId: loc.location.placeId,
        },
      })),
    };
  }

  // Convert to database update format
  private toDbUpdateFormat(): any {
    return {
      email: this.email.toLowerCase(),
      password_hash: this.passwordHash,
      first_name: this.firstName,
      last_name: this.lastName,
      phone_number: this.phoneNumber,
      preferences: {
        preferredProviders: this.preferences.preferredProviders,
        defaultSortCriteria: this.preferences.defaultSortCriteria,
        maxWaitTime: this.preferences.maxWaitTime,
        priceRange: this.preferences.priceRange,
        vehicleTypePreferences: this.preferences.vehicleTypePreferences,
      },
      saved_locations: this.savedLocations.map(loc => ({
        name: loc.name,
        location: {
          latitude: loc.location.latitude,
          longitude: loc.location.longitude,
          address: loc.location.address,
          placeId: loc.location.placeId,
        },
      })),
    };
  }

  // Convert from database format
  private static fromDbFormat(row: UserRow): User {
    const user = new User({
      userId: row.user_id,
      email: row.email,
      passwordHash: row.password_hash,
      firstName: row.first_name,
      lastName: row.last_name,
      phoneNumber: row.phone_number,
      preferences: {
        preferredProviders: row.preferences.preferredProviders,
        defaultSortCriteria: row.preferences.defaultSortCriteria as SortCriteria,
        maxWaitTime: row.preferences.maxWaitTime,
        priceRange: row.preferences.priceRange,
        vehicleTypePreferences: row.preferences.vehicleTypePreferences as VehicleType[],
      },
      savedLocations: row.saved_locations.map(loc => ({
        name: loc.name,
        location: {
          latitude: loc.location.latitude,
          longitude: loc.location.longitude,
          address: loc.location.address,
          placeId: loc.location.placeId,
        },
      })),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    });
    user.id = row.id;
    return user;
  }

  // Save user to database
  public async save(): Promise<User> {
    const supabase = getSupabaseServiceClient();
    
    const queryMonitor = User.getQueryMonitor();
    if (!queryMonitor) {
      // Fallback without monitoring
      const validation = this.validate();
      if (!validation.isValid) {
        throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
      }

      const userData = {
        user_id: this.userId,
        email: this.email,
        password_hash: this.passwordHash,
        preferences: this.preferences,
        saved_locations: this.savedLocations,
        updated_at: new Date().toISOString()
      };

      const { data, error } = await supabase
        .from('users')
        .upsert(userData)
        .select()
        .single();

      if (error) {
        throw new Error(`Failed to save user: ${error.message}`);
      }

      return User.fromDbFormat(data);
    }
    
    return queryMonitor.monitorQuery(
      'user_save',
      async () => {
        try {
          const validation = this.validate();
          if (!validation.isValid) {
            throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
          }

          const userData = this.toDbFormat();

          if (this.id) {
            // Update existing user
            const updateData = this.toDbUpdateFormat();
            const { data, error } = await supabase
              .from('users')
              .update(updateData)
              .eq('id', this.id)
              .select()
              .single();

            if (error) {
              logger.error('Error updating user', { error, userId: this.userId });
              throw error;
            }

            return User.fromDbFormat(data);
          } else {
            // Create new user
            const userData = this.toDbFormat();
            const { data, error } = await supabase
              .from('users')
              .insert(userData)
              .select()
              .single();

            if (error) {
              logger.error('Error creating user', { error, email: this.email });
              throw error;
            }

            return User.fromDbFormat(data);
          }
        } catch (error) {
          logger.error('Error saving user', { error, userId: this.userId });
          throw error;
        }
      },
      `UPDATE users SET ... WHERE id = '${this.id}' OR INSERT INTO users (...) VALUES (...)`
    );
  }

  // Static methods for querying users
  public static async findByEmail(email: string): Promise<User | null> {
    const supabase = getSupabaseServiceClient();
    
    const queryMonitor = User.getQueryMonitor();
    if (!queryMonitor) {
      // Fallback without monitoring
      try {
        const { data, error } = await supabase
          .from('users')
          .select('*')
          .eq('email', email.toLowerCase())
          .single();

        if (error) {
          if (error.code === 'PGRST116') {
            return null; // User not found
          }
          throw new Error(`Failed to find user by email: ${error.message}`);
        }

        return User.fromDbFormat(data);
      } catch (error) {
        logger.error('Error finding user by email', { error, email });
        throw error;
      }
    }
    
    return queryMonitor.monitorQuery(
      'user_find_by_email',
      async () => {
        try {
          const { data, error } = await supabase
            .from('users')
            .select('*')
            .eq('email', email.toLowerCase())
            .single();

          if (error) {
            if (error.code === 'PGRST116') {
              // No rows returned
              return null;
            }
            logger.error('Error finding user by email', { error, email });
            throw error;
          }

          return User.fromDbFormat(data);
        } catch (error) {
          logger.error('Error finding user by email', { error, email });
          throw error;
        }
      },
      `SELECT * FROM users WHERE email = '${email.toLowerCase()}'`
    );
  }

  public static async findByUserId(userId: string): Promise<User | null> {
    const supabase = getSupabaseServiceClient();
    
    const queryMonitor = User.getQueryMonitor();
    if (!queryMonitor) {
      // Fallback without monitoring
      try {
        const { data, error } = await supabase
          .from('users')
          .select('*')
          .eq('user_id', userId)
          .single();

        if (error) {
          if (error.code === 'PGRST116') {
            return null; // User not found
          }
          throw new Error(`Failed to find user by ID: ${error.message}`);
        }

        return User.fromDbFormat(data);
      } catch (error) {
        logger.error('Error finding user by ID', { error, userId });
        throw error;
      }
    }
    
    return queryMonitor.monitorQuery(
      'user_find_by_user_id',
      async () => {
        try {
          const { data, error } = await supabase
            .from('users')
            .select('*')
            .eq('user_id', userId)
            .single();

          if (error) {
            if (error.code === 'PGRST116') {
              // No rows returned
              return null;
            }
            logger.error('Error finding user by userId', { error, userId });
            throw error;
          }

          return User.fromDbFormat(data);
        } catch (error) {
          logger.error('Error finding user by userId', { error, userId });
          throw error;
        }
      },
      `SELECT * FROM users WHERE user_id = '${userId}'`
    );
  }

  public static async findById(id: string): Promise<User | null> {
    const supabase = getSupabaseServiceClient();
    
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', id)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          // No rows returned
          return null;
        }
        logger.error('Error finding user by id', { error, id });
        throw error;
      }

      return User.fromDbFormat(data);
    } catch (error) {
      logger.error('Error finding user by id', { error, id });
      throw error;
    }
  }

  // Update user preferences
  public async updatePreferences(preferences: Partial<UserPreferences>): Promise<User> {
    this.preferences = { ...this.preferences, ...preferences };
    return this.save();
  }

  // Add saved location
  public async addSavedLocation(location: SavedLocation): Promise<User> {
    if (this.savedLocations.length >= 10) {
      throw new Error('Maximum 10 saved locations allowed');
    }

    // Check if location with same name already exists
    const existingIndex = this.savedLocations.findIndex(loc => loc.name === location.name);
    if (existingIndex >= 0) {
      // Update existing location
      this.savedLocations[existingIndex] = location;
    } else {
      // Add new location
      this.savedLocations.push(location);
    }

    return this.save();
  }

  // Remove saved location
  public async removeSavedLocation(locationName: string): Promise<User> {
    this.savedLocations = this.savedLocations.filter(loc => loc.name !== locationName);
    return this.save();
  }

  // Delete user
  public async delete(): Promise<void> {
    if (!this.id) {
      throw new Error('Cannot delete user without id');
    }

    const supabase = getSupabaseServiceClient();
    
    try {
      const { error } = await supabase
        .from('users')
        .delete()
        .eq('id', this.id);

      if (error) {
        logger.error('Error deleting user', { error, userId: this.userId });
        throw error;
      }

      logger.info('User deleted successfully', { userId: this.userId });
    } catch (error) {
      logger.error('Error deleting user', { error, userId: this.userId });
      throw error;
    }
  }

  // Convert to UserProfile interface
  public toProfile(): UserProfile {
    return {
      userId: this.userId,
      email: this.email,
      passwordHash: this.passwordHash,
      firstName: this.firstName,
      lastName: this.lastName,
      phoneNumber: this.phoneNumber,
      preferences: this.preferences,
      savedLocations: this.savedLocations,
      createdAt: this.createdAt || new Date(),
      updatedAt: this.updatedAt || new Date(),
    };
  }
}