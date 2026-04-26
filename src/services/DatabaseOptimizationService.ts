import { getSupabaseServiceClient } from '../config/supabase';
import { logger } from '../utils/logger';

/**
 * Database optimization service for PostgreSQL/Supabase
 * Handles query optimization, indexing, and performance monitoring
 */
export class DatabaseOptimizationService {
  private supabase = getSupabaseServiceClient();

  /**
   * Create additional indexes for frequently queried fields
   */
  async createOptimizationIndexes(): Promise<void> {
    try {
      logger.info('Creating database optimization indexes');

      // Create composite indexes for common query patterns
      const indexQueries = [
        // User lookup by email and status (for active users)
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_email_created 
         ON users(email, created_at DESC)`,
        
        // User preferences lookup (for provider filtering)
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_preferences_providers 
         ON users USING GIN ((preferences->'preferredProviders'))`,
        
        // Saved locations search (for location autocomplete)
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_saved_locations 
         ON users USING GIN (saved_locations)`,
        
        // Ride history by user and date range (for analytics)
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ride_history_user_date 
         ON ride_history(user_id, created_at DESC)`,
        
        // Ride history by provider (for provider analytics)
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ride_history_provider 
         ON ride_history(selected_provider, created_at DESC)`,
        
        // Ride history location search (for route analytics)
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ride_history_pickup_location 
         ON ride_history USING GIN (pickup_location)`,
        
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ride_history_destination 
         ON ride_history USING GIN (destination)`,
        
        // Composite index for user ride history with provider
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ride_history_user_provider_date 
         ON ride_history(user_id, selected_provider, created_at DESC)`,
        
        // Index for request status tracking
        `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ride_history_request_status 
         ON ride_history(request_id, created_at DESC)`
      ];

      for (const query of indexQueries) {
        try {
          const { error } = await this.supabase.rpc('execute_sql', { sql: query });
          if (error) {
            logger.warn('Index creation warning', { error: error.message, query });
          } else {
            logger.info('Index created successfully', { query: query.split('\n')[0] });
          }
        } catch (error) {
          logger.warn('Index creation failed', { error, query: query.split('\n')[0] });
        }
      }

      logger.info('Database optimization indexes creation completed');
    } catch (error) {
      logger.error('Failed to create optimization indexes', { error });
      throw error;
    }
  }

  /**
   * Optimize user queries with efficient filtering and sorting
   */
  async getOptimizedUserProfile(userId: string): Promise<any> {
    try {
      const { data, error } = await this.supabase
        .from('users')
        .select(`
          id,
          user_id,
          email,
          first_name,
          last_name,
          phone_number,
          preferences,
          saved_locations,
          created_at,
          updated_at
        `)
        .eq('user_id', userId)
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      logger.error('Optimized user profile query failed', { error, userId });
      throw error;
    }
  }

  /**
   * Optimized ride history query with pagination and filtering
   */
  async getOptimizedRideHistory(
    userId: string,
    options: {
      limit?: number;
      offset?: number;
      provider?: string;
      startDate?: Date;
      endDate?: Date;
    } = {}
  ): Promise<any[]> {
    try {
      const { limit = 20, offset = 0, provider, startDate, endDate } = options;

      let query = this.supabase
        .from('ride_history')
        .select(`
          id,
          request_id,
          pickup_location,
          destination,
          comparison_results,
          selected_provider,
          created_at
        `)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      // Add optional filters
      if (provider) {
        query = query.eq('selected_provider', provider);
      }

      if (startDate) {
        query = query.gte('created_at', startDate.toISOString());
      }

      if (endDate) {
        query = query.lte('created_at', endDate.toISOString());
      }

      const { data, error } = await query;

      if (error) throw error;
      return data || [];
    } catch (error) {
      logger.error('Optimized ride history query failed', { error, userId, options });
      throw error;
    }
  }

  /**
   * Optimized user search by email with case-insensitive matching
   */
  async findUserByEmailOptimized(email: string): Promise<any> {
    try {
      const { data, error } = await this.supabase
        .from('users')
        .select(`
          id,
          user_id,
          email,
          password_hash,
          first_name,
          last_name,
          phone_number,
          preferences,
          saved_locations,
          created_at,
          updated_at
        `)
        .ilike('email', email.toLowerCase())
        .single();

      if (error && error.code !== 'PGRST116') {
        throw error;
      }

      return error?.code === 'PGRST116' ? null : data;
    } catch (error) {
      logger.error('Optimized user email search failed', { error, email });
      throw error;
    }
  }

  /**
   * Batch user preferences update for better performance
   */
  async batchUpdateUserPreferences(updates: Array<{ userId: string; preferences: any }>): Promise<void> {
    try {
      const batchSize = 100;
      
      for (let i = 0; i < updates.length; i += batchSize) {
        const batch = updates.slice(i, i + batchSize);
        
        const { error } = await this.supabase.rpc('batch_update_user_preferences', {
          updates: batch
        });

        if (error) {
          logger.error('Batch preferences update failed', { error, batchStart: i });
          throw error;
        }
      }

      logger.info('Batch user preferences update completed', { totalUpdates: updates.length });
    } catch (error) {
      logger.error('Batch user preferences update failed', { error });
      throw error;
    }
  }

  /**
   * Get database performance statistics
   */
  async getPerformanceStats(): Promise<any> {
    try {
      // Get table sizes and index usage
      const { data: tableStats, error: tableError } = await this.supabase.rpc('get_table_stats');
      const { data: indexStats, error: indexError } = await this.supabase.rpc('get_index_stats');
      const { data: queryStats, error: queryError } = await this.supabase.rpc('get_slow_queries');

      if (tableError || indexError || queryError) {
        logger.warn('Some performance stats unavailable', { 
          tableError, 
          indexError, 
          queryError 
        });
      }

      return {
        tables: tableStats || [],
        indexes: indexStats || [],
        slowQueries: queryStats || [],
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.error('Failed to get performance stats', { error });
      return {
        tables: [],
        indexes: [],
        slowQueries: [],
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * Analyze and suggest query optimizations
   */
  async analyzeQueryPerformance(query: string): Promise<any> {
    try {
      const { data, error } = await this.supabase.rpc('explain_query', { 
        query_text: query 
      });

      if (error) {
        logger.warn('Query analysis failed', { error, query });
        return { analysis: 'Analysis unavailable', suggestions: [] };
      }

      return {
        analysis: data,
        suggestions: this.generateOptimizationSuggestions(data),
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.error('Query performance analysis failed', { error, query });
      return { 
        analysis: 'Analysis failed', 
        suggestions: [],
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * Generate optimization suggestions based on query analysis
   */
  private generateOptimizationSuggestions(analysisData: any): string[] {
    const suggestions: string[] = [];

    if (!analysisData) return suggestions;

    // Basic suggestions based on common patterns
    const analysisText = JSON.stringify(analysisData).toLowerCase();

    if (analysisText.includes('seq scan')) {
      suggestions.push('Consider adding an index for sequential scan operations');
    }

    if (analysisText.includes('sort')) {
      suggestions.push('Consider adding an index to avoid sorting operations');
    }

    if (analysisText.includes('nested loop')) {
      suggestions.push('Consider optimizing join conditions or adding indexes');
    }

    if (analysisText.includes('hash join')) {
      suggestions.push('Query is using efficient hash joins');
    }

    return suggestions;
  }

  /**
   * Monitor connection pool status
   */
  async getConnectionPoolStats(): Promise<any> {
    try {
      // Supabase manages connection pooling automatically
      // We can monitor active connections and provide basic stats
      const { data, error } = await this.supabase.rpc('get_connection_stats');

      if (error) {
        logger.warn('Connection stats unavailable', { error });
        return {
          status: 'managed_by_supabase',
          message: 'Connection pooling is automatically managed by Supabase',
          timestamp: new Date().toISOString()
        };
      }

      return {
        ...data,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.error('Failed to get connection pool stats', { error });
      return {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Clean up old ride history data for performance
   */
  async cleanupOldRideHistory(daysToKeep: number = 365): Promise<number> {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

      const { data, error } = await this.supabase
        .from('ride_history')
        .delete()
        .lt('created_at', cutoffDate.toISOString())
        .select('id');

      if (error) throw error;

      const deletedCount = data?.length || 0;
      logger.info('Old ride history cleanup completed', { 
        deletedCount, 
        cutoffDate: cutoffDate.toISOString() 
      });

      return deletedCount;
    } catch (error) {
      logger.error('Ride history cleanup failed', { error, daysToKeep });
      throw error;
    }
  }

  /**
   * Vacuum and analyze tables for optimal performance
   */
  async optimizeTables(): Promise<void> {
    try {
      logger.info('Starting table optimization');

      // Note: VACUUM and ANALYZE are typically handled automatically by Supabase
      // But we can trigger statistics updates
      const { error } = await this.supabase.rpc('refresh_table_stats');

      if (error) {
        logger.warn('Table optimization warning', { error });
      } else {
        logger.info('Table optimization completed successfully');
      }
    } catch (error) {
      logger.error('Table optimization failed', { error });
      throw error;
    }
  }
}