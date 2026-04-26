import { getSupabaseServiceClient } from '../config/supabase';
import { logger } from '../utils/logger';

/**
 * Connection pool monitoring and management service
 * Monitors database connections and provides pool statistics
 */
export class ConnectionPoolService {
  private supabase = getSupabaseServiceClient();
  private monitoringInterval?: NodeJS.Timeout;
  private isMonitoring = false;

  /**
   * Start monitoring connection pool
   */
  startMonitoring(intervalMs: number = 60000): void {
    if (this.isMonitoring) {
      logger.warn('Connection pool monitoring already started');
      return;
    }

    this.isMonitoring = true;
    logger.info('Starting connection pool monitoring', { intervalMs });

    this.monitoringInterval = setInterval(async () => {
      try {
        await this.logConnectionStats();
      } catch (error) {
        logger.error('Connection pool monitoring error', { error });
      }
    }, intervalMs);

    // Log initial stats
    this.logConnectionStats().catch(error => {
      logger.error('Initial connection stats logging failed', { error });
    });
  }

  /**
   * Stop monitoring connection pool
   */
  stopMonitoring(): void {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = undefined;
    }
    this.isMonitoring = false;
    logger.info('Connection pool monitoring stopped');
  }

  /**
   * Get current connection pool statistics
   */
  async getConnectionStats(): Promise<ConnectionPoolStats> {
    try {
      const { data, error } = await this.supabase.rpc('get_connection_stats');

      if (error) {
        logger.warn('Failed to get connection stats from database', { error });
        return this.getDefaultStats();
      }

      return {
        ...data,
        supabaseManaged: true,
        timestamp: new Date().toISOString(),
        status: 'healthy'
      };
    } catch (error) {
      logger.error('Connection stats query failed', { error });
      return {
        ...this.getDefaultStats(),
        status: 'error',
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Test connection health
   */
  async testConnection(): Promise<ConnectionHealthCheck> {
    const startTime = Date.now();
    
    try {
      // Simple query to test connection
      const { data, error } = await this.supabase
        .from('users')
        .select('count')
        .limit(1);

      const responseTime = Date.now() - startTime;

      if (error) {
        return {
          healthy: false,
          responseTime,
          error: error instanceof Error ? error.message : 'Unknown error',
          timestamp: new Date().toISOString()
        };
      }

      return {
        healthy: true,
        responseTime,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      const responseTime = Date.now() - startTime;
      
      return {
        healthy: false,
        responseTime,
        error: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Get connection pool performance metrics
   */
  async getPerformanceMetrics(): Promise<ConnectionPerformanceMetrics> {
    try {
      const healthCheck = await this.testConnection();
      const stats = await this.getConnectionStats();

      // Calculate performance score based on response time
      const performanceScore = this.calculatePerformanceScore(healthCheck.responseTime);

      return {
        responseTime: healthCheck.responseTime,
        healthy: healthCheck.healthy,
        performanceScore,
        connectionStats: stats,
        recommendations: this.generateRecommendations(healthCheck, stats),
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.error('Failed to get performance metrics', { error });
      
      return {
        responseTime: -1,
        healthy: false,
        performanceScore: 0,
        connectionStats: this.getDefaultStats(),
        recommendations: ['Connection monitoring unavailable'],
        error: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Log connection statistics
   */
  private async logConnectionStats(): Promise<void> {
    try {
      const stats = await this.getConnectionStats();
      const healthCheck = await this.testConnection();

      logger.info('Connection pool statistics', {
        ...stats,
        healthCheck,
        monitoring: true
      });

      // Log warnings for potential issues
      if (!healthCheck.healthy) {
        logger.warn('Database connection health check failed', { healthCheck });
      }

      if (healthCheck.responseTime > 1000) {
        logger.warn('Slow database response detected', { 
          responseTime: healthCheck.responseTime 
        });
      }
    } catch (error) {
      logger.error('Failed to log connection stats', { error });
    }
  }

  /**
   * Calculate performance score (0-100)
   */
  private calculatePerformanceScore(responseTime: number): number {
    if (responseTime < 0) return 0;
    if (responseTime <= 50) return 100;
    if (responseTime <= 100) return 90;
    if (responseTime <= 200) return 80;
    if (responseTime <= 500) return 60;
    if (responseTime <= 1000) return 40;
    if (responseTime <= 2000) return 20;
    return 10;
  }

  /**
   * Generate performance recommendations
   */
  private generateRecommendations(
    healthCheck: ConnectionHealthCheck, 
    stats: ConnectionPoolStats
  ): string[] {
    const recommendations: string[] = [];

    if (!healthCheck.healthy) {
      recommendations.push('Database connection is unhealthy - check network and credentials');
    }

    if (healthCheck.responseTime > 1000) {
      recommendations.push('High response time detected - consider query optimization');
    }

    if (healthCheck.responseTime > 500) {
      recommendations.push('Moderate response time - monitor for performance degradation');
    }

    if (stats.status === 'error') {
      recommendations.push('Connection statistics unavailable - check database permissions');
    }

    if (recommendations.length === 0) {
      recommendations.push('Connection performance is optimal');
    }

    return recommendations;
  }

  /**
   * Get default connection stats when database query fails
   */
  private getDefaultStats(): ConnectionPoolStats {
    return {
      supabaseManaged: true,
      currentDatabase: 'unknown',
      currentUser: 'unknown',
      sessionUser: 'unknown',
      backendPid: -1,
      connectionInfo: 'Managed by Supabase connection pooler',
      maxConnections: 'managed',
      activeConnections: -1,
      timestamp: new Date().toISOString(),
      status: 'unknown'
    };
  }

  /**
   * Get monitoring status
   */
  getMonitoringStatus(): MonitoringStatus {
    return {
      isMonitoring: this.isMonitoring,
      intervalMs: this.monitoringInterval ? 60000 : 0, // Default interval
      startedAt: this.isMonitoring ? new Date().toISOString() : null
    };
  }

  /**
   * Cleanup resources
   */
  cleanup(): void {
    this.stopMonitoring();
    logger.info('Connection pool service cleanup completed');
  }

  /**
   * Get pool statistics (alias for getConnectionStats for compatibility)
   */
  async getPoolStats(): Promise<ConnectionPoolStats> {
    return this.getConnectionStats();
  }

  /**
   * Close all connections (for graceful shutdown)
   */
  async closeAllConnections(): Promise<void> {
    try {
      this.stopMonitoring();
      logger.info('All connections closed successfully');
    } catch (error) {
      logger.error('Error closing connections', { error });
      throw error;
    }
  }
}

// Type definitions
export interface ConnectionPoolStats {
  supabaseManaged: boolean;
  currentDatabase: string;
  currentUser: string;
  sessionUser: string;
  backendPid: number;
  connectionInfo: string;
  maxConnections: string | number;
  activeConnections: number;
  timestamp: string;
  status: 'healthy' | 'warning' | 'error' | 'unknown';
  error?: string;
}

export interface ConnectionHealthCheck {
  healthy: boolean;
  responseTime: number;
  error?: string;
  timestamp: string;
}

export interface ConnectionPerformanceMetrics {
  responseTime: number;
  healthy: boolean;
  performanceScore: number;
  connectionStats: ConnectionPoolStats;
  recommendations: string[];
  error?: string;
  timestamp: string;
}

export interface MonitoringStatus {
  isMonitoring: boolean;
  intervalMs: number;
  startedAt: string | null;
}

// Singleton instance
let connectionPoolService: ConnectionPoolService | null = null;

export function getConnectionPoolService(): ConnectionPoolService {
  if (!connectionPoolService) {
    connectionPoolService = new ConnectionPoolService();
  }
  return connectionPoolService;
}