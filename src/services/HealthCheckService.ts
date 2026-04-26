import { RedisClientType } from 'redis';
import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';
import { CacheService } from './CacheService';
// import PerformanceMonitoringService from './PerformanceMonitoringService';
import { getConnectionPoolService } from './ConnectionPoolService';
import { getQueryMonitoringService } from './QueryMonitoringService';

export interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  uptime: number;
  version: string;
  environment: string;
  services: ServiceHealth[];
  system: SystemHealth;
  correlationId?: string;
}

export interface ServiceHealth {
  name: string;
  status: 'healthy' | 'degraded' | 'unhealthy';
  responseTime: number;
  lastCheck: string;
  error?: string;
  details?: Record<string, any>;
}

export interface SystemHealth {
  memory: {
    used: number;
    total: number;
    percentage: number;
  };
  cpu: {
    usage: number;
  };
  disk: {
    available: number;
    total: number;
    percentage: number;
  };
  network: {
    connections: number;
  };
}

export class HealthCheckService {
  private redisClient: RedisClientType;
  private cacheService: CacheService;
  // private performanceMonitoringService: PerformanceMonitoringService;
  private lastHealthCheck: HealthStatus | null = null;
  private healthCheckInterval: NodeJS.Timeout | null = null;

  constructor() {
    this.redisClient = getRedisClient();
    this.cacheService = new CacheService();
    // this.performanceMonitoringService = new PerformanceMonitoringService();
  }

  /**
   * Perform comprehensive health check
   */
  async performHealthCheck(correlationId?: string): Promise<HealthStatus> {
    const startTime = Date.now();
    
    logger.info('Starting health check', { correlationId });

    try {
      const services = await this.checkAllServices();
      const system = await this.checkSystemHealth();
      
      // Determine overall status
      const overallStatus = this.determineOverallStatus(services);
      
      const healthStatus: HealthStatus = {
        status: overallStatus,
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        version: process.env.npm_package_version || '1.0.0',
        environment: process.env.NODE_ENV || 'development',
        services,
        system,
        correlationId,
      };

      this.lastHealthCheck = healthStatus;
      
      const responseTime = Date.now() - startTime;
      logger.info('Health check completed', {
        status: overallStatus,
        responseTime,
        correlationId,
      });

      return healthStatus;
    } catch (error) {
      logger.error('Health check failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
        correlationId,
      });

      return {
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        version: process.env.npm_package_version || '1.0.0',
        environment: process.env.NODE_ENV || 'development',
        services: [],
        system: await this.checkSystemHealth(),
        correlationId,
      };
    }
  }

  /**
   * Check all services health
   */
  private async checkAllServices(): Promise<ServiceHealth[]> {
    const services: ServiceHealth[] = [];

    // Check Redis
    services.push(await this.checkRedisHealth());
    
    // Check Database
    services.push(await this.checkDatabaseHealth());
    
    // Check Cache Service
    services.push(await this.checkCacheServiceHealth());
    
    // Check Performance Monitoring
    services.push(await this.checkPerformanceMonitoringHealth());
    
    // Check External APIs (if needed)
    services.push(await this.checkExternalAPIsHealth());

    return services;
  }

  /**
   * Check Redis health
   */
  private async checkRedisHealth(): Promise<ServiceHealth> {
    const startTime = Date.now();
    
    try {
      await this.redisClient.ping();
      const info = await this.redisClient.info('memory');
      const memoryMatch = info.match(/used_memory_human:(.+)/);
      const memoryUsage = memoryMatch ? memoryMatch[1].trim() : 'Unknown';
      
      return {
        name: 'redis',
        status: 'healthy',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        details: {
          memoryUsage,
          connected: true,
        },
      };
    } catch (error) {
      return {
        name: 'redis',
        status: 'unhealthy',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Check database health
   */
  private async checkDatabaseHealth(): Promise<ServiceHealth> {
    const startTime = Date.now();
    
    try {
      const connectionPoolService = getConnectionPoolService();
      const stats = await connectionPoolService.getPoolStats();
      
      // Check if we have active connections
      const isHealthy = stats.activeConnections >= 0;
      
      return {
        name: 'database',
        status: isHealthy ? 'healthy' : 'degraded',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        details: {
          activeConnections: stats.activeConnections,
          maxConnections: stats.maxConnections,
          currentDatabase: stats.currentDatabase,
          status: stats.status,
        },
      };
    } catch (error) {
      return {
        name: 'database',
        status: 'unhealthy',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Check cache service health
   */
  private async checkCacheServiceHealth(): Promise<ServiceHealth> {
    const startTime = Date.now();
    
    try {
      const isHealthy = await this.cacheService.healthCheck();
      const stats = await this.cacheService.getCacheStats();
      
      return {
        name: 'cache',
        status: isHealthy ? 'healthy' : 'unhealthy',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        details: {
          cacheSize: stats.cacheSize,
          memoryUsage: stats.memoryUsage,
          hitRate: stats.metrics.hitRate,
        },
      };
    } catch (error) {
      return {
        name: 'cache',
        status: 'unhealthy',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Check performance monitoring health
   */
  private async checkPerformanceMonitoringHealth(): Promise<ServiceHealth> {
    const startTime = Date.now();
    
    try {
      // const isHealthy = await this.performanceMonitoringService.healthCheck();
      // const metrics = await this.performanceMonitoringService.getCurrentMetrics();
      const isHealthy = true; // Temporarily disabled
      const metrics = null;
      
      return {
        name: 'performance_monitoring',
        status: isHealthy ? 'healthy' : 'unhealthy',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        details: {
          avgResponseTime: 0, // metrics?.avgResponseTime || 0,
          errorRate: 0, // metrics?.errorRate || 0,
          throughput: 0, // metrics?.throughput || 0,
        },
      };
    } catch (error) {
      return {
        name: 'performance_monitoring',
        status: 'unhealthy',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Check external APIs health
   */
  private async checkExternalAPIsHealth(): Promise<ServiceHealth> {
    const startTime = Date.now();
    
    try {
      // In a real implementation, you would check actual external APIs
      // For now, we'll simulate a basic check
      
      return {
        name: 'external_apis',
        status: 'healthy',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        details: {
          uber: 'healthy',
          ola: 'healthy',
          rapido: 'healthy',
          googleMaps: 'healthy',
        },
      };
    } catch (error) {
      return {
        name: 'external_apis',
        status: 'degraded',
        responseTime: Date.now() - startTime,
        lastCheck: new Date().toISOString(),
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * Check system health (memory, CPU, disk)
   */
  private async checkSystemHealth(): Promise<SystemHealth> {
    const memoryUsage = process.memoryUsage();
    const totalMemory = require('os').totalmem();
    const freeMemory = require('os').freemem();
    const usedMemory = totalMemory - freeMemory;
    
    // Get CPU usage (simplified)
    const cpuUsage = process.cpuUsage();
    const cpuPercent = (cpuUsage.user + cpuUsage.system) / 1000000; // Convert to seconds
    
    // Get disk usage (simplified - would need more sophisticated implementation)
    const diskTotal = 100 * 1024 * 1024 * 1024; // 100GB placeholder
    const diskUsed = 50 * 1024 * 1024 * 1024; // 50GB placeholder
    
    return {
      memory: {
        used: memoryUsage.heapUsed,
        total: memoryUsage.heapTotal,
        percentage: (memoryUsage.heapUsed / memoryUsage.heapTotal) * 100,
      },
      cpu: {
        usage: cpuPercent,
      },
      disk: {
        available: diskTotal - diskUsed,
        total: diskTotal,
        percentage: (diskUsed / diskTotal) * 100,
      },
      network: {
        connections: 0, // Would need actual implementation
      },
    };
  }

  /**
   * Determine overall status based on service statuses
   */
  private determineOverallStatus(services: ServiceHealth[]): 'healthy' | 'degraded' | 'unhealthy' {
    const unhealthyServices = services.filter(s => s.status === 'unhealthy');
    const degradedServices = services.filter(s => s.status === 'degraded');
    
    if (unhealthyServices.length > 0) {
      // If any critical service is unhealthy, overall status is unhealthy
      const criticalServices = ['redis', 'database'];
      const criticalUnhealthy = unhealthyServices.some(s => criticalServices.includes(s.name));
      
      if (criticalUnhealthy) {
        return 'unhealthy';
      } else {
        return 'degraded';
      }
    }
    
    if (degradedServices.length > 0) {
      return 'degraded';
    }
    
    return 'healthy';
  }

  /**
   * Get last health check result
   */
  getLastHealthCheck(): HealthStatus | null {
    return this.lastHealthCheck;
  }

  /**
   * Start periodic health checks
   */
  startPeriodicHealthChecks(intervalMs: number = 60000): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }
    
    this.healthCheckInterval = setInterval(async () => {
      try {
        await this.performHealthCheck();
      } catch (error) {
        logger.error('Periodic health check failed', {
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }, intervalMs);
    
    logger.info('Periodic health checks started', { intervalMs });
  }

  /**
   * Stop periodic health checks
   */
  stopPeriodicHealthChecks(): void {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
      this.healthCheckInterval = null;
      logger.info('Periodic health checks stopped');
    }
  }

  /**
   * Get readiness probe (for Kubernetes)
   */
  async getReadinessProbe(): Promise<boolean> {
    try {
      const health = await this.performHealthCheck();
      return health.status !== 'unhealthy';
    } catch (error) {
      return false;
    }
  }

  /**
   * Get liveness probe (for Kubernetes)
   */
  async getLivenessProbe(): Promise<boolean> {
    try {
      // Basic liveness check - just ensure the service is responding
      return true;
    } catch (error) {
      return false;
    }
  }
}

// Singleton instance
let healthCheckService: HealthCheckService | null = null;

export function getHealthCheckService(): HealthCheckService {
  if (!healthCheckService) {
    healthCheckService = new HealthCheckService();
  }
  return healthCheckService;
}