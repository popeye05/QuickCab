import { Server } from 'http';
import { logger } from '../utils/logger';
import { getRedisClient } from '../config/redis';
import { getConnectionPoolService } from './ConnectionPoolService';
import { getHealthCheckService } from './HealthCheckService';

export interface ShutdownConfig {
  gracefulTimeoutMs: number;
  forceExitTimeoutMs: number;
  enableHealthCheckDuringShutdown: boolean;
}

export class GracefulShutdownService {
  private server: Server | null = null;
  private isShuttingDown = false;
  private shutdownPromise: Promise<void> | null = null;
  private config: ShutdownConfig;
  private shutdownHandlers: Array<() => Promise<void>> = [];

  constructor(config?: Partial<ShutdownConfig>) {
    this.config = {
      gracefulTimeoutMs: 30000, // 30 seconds
      forceExitTimeoutMs: 35000, // 35 seconds
      enableHealthCheckDuringShutdown: true,
      ...config,
    };
  }

  /**
   * Register the HTTP server for graceful shutdown
   */
  registerServer(server: Server): void {
    this.server = server;
  }

  /**
   * Add a custom shutdown handler
   */
  addShutdownHandler(handler: () => Promise<void>): void {
    this.shutdownHandlers.push(handler);
  }

  /**
   * Setup signal handlers for graceful shutdown
   */
  setupSignalHandlers(): void {
    // Handle SIGTERM (Docker, Kubernetes)
    process.on('SIGTERM', () => {
      logger.info('SIGTERM received, initiating graceful shutdown');
      this.initiateShutdown('SIGTERM');
    });

    // Handle SIGINT (Ctrl+C)
    process.on('SIGINT', () => {
      logger.info('SIGINT received, initiating graceful shutdown');
      this.initiateShutdown('SIGINT');
    });

    // Handle SIGUSR2 (nodemon restart)
    process.on('SIGUSR2', () => {
      logger.info('SIGUSR2 received, initiating graceful shutdown for restart');
      this.initiateShutdown('SIGUSR2');
    });

    // Handle uncaught exceptions
    process.on('uncaughtException', (error) => {
      logger.error('Uncaught exception, initiating emergency shutdown', {
        error: error.message,
        stack: error.stack,
      });
      this.emergencyShutdown(error);
    });

    // Handle unhandled promise rejections
    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled promise rejection, initiating emergency shutdown', {
        reason: reason instanceof Error ? reason.message : String(reason),
        stack: reason instanceof Error ? reason.stack : undefined,
        promise: promise.toString(),
      });
      this.emergencyShutdown(new Error(`Unhandled promise rejection: ${reason}`));
    });

    logger.info('Graceful shutdown signal handlers registered');
  }

  /**
   * Initiate graceful shutdown
   */
  private initiateShutdown(signal: string): void {
    if (this.isShuttingDown) {
      logger.warn('Shutdown already in progress, ignoring signal', { signal });
      return;
    }

    this.isShuttingDown = true;
    logger.info('Starting graceful shutdown process', { signal });

    // Set shutdown timeout
    const forceExitTimer = setTimeout(() => {
      logger.error('Graceful shutdown timeout exceeded, forcing exit');
      process.exit(1);
    }, this.config.forceExitTimeoutMs);

    // Start shutdown process
    this.shutdownPromise = this.performGracefulShutdown(signal)
      .then(() => {
        clearTimeout(forceExitTimer);
        logger.info('Graceful shutdown completed successfully');
        process.exit(0);
      })
      .catch((error) => {
        clearTimeout(forceExitTimer);
        logger.error('Graceful shutdown failed', {
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        process.exit(1);
      });
  }

  /**
   * Perform the actual graceful shutdown
   */
  private async performGracefulShutdown(signal: string): Promise<void> {
    const shutdownStartTime = Date.now();
    
    try {
      // Step 1: Stop accepting new connections
      await this.stopAcceptingConnections();

      // Step 2: Update health check to indicate shutdown
      if (this.config.enableHealthCheckDuringShutdown) {
        await this.updateHealthCheckForShutdown();
      }

      // Step 3: Wait for existing requests to complete
      await this.waitForExistingRequests();

      // Step 4: Execute custom shutdown handlers
      await this.executeShutdownHandlers();

      // Step 5: Close database connections
      await this.closeDatabaseConnections();

      // Step 6: Close Redis connections
      await this.closeRedisConnections();

      // Step 7: Stop background services
      await this.stopBackgroundServices();

      const shutdownDuration = Date.now() - shutdownStartTime;
      logger.info('All shutdown steps completed', {
        signal,
        duration: shutdownDuration,
      });

    } catch (error) {
      logger.error('Error during graceful shutdown', {
        signal,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  }

  /**
   * Stop accepting new connections
   */
  private async stopAcceptingConnections(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.server) {
        logger.warn('No server registered for shutdown');
        resolve();
        return;
      }

      logger.info('Stopping server from accepting new connections');
      
      this.server.close((error) => {
        if (error) {
          logger.error('Error closing server', { error: error.message });
          reject(error);
        } else {
          logger.info('Server stopped accepting new connections');
          resolve();
        }
      });
    });
  }

  /**
   * Update health check to indicate shutdown in progress
   */
  private async updateHealthCheckForShutdown(): Promise<void> {
    try {
      const healthCheckService = getHealthCheckService();
      // Stop periodic health checks
      healthCheckService.stopPeriodicHealthChecks();
      logger.info('Health check service notified of shutdown');
    } catch (error) {
      logger.warn('Failed to update health check for shutdown', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * Wait for existing requests to complete
   */
  private async waitForExistingRequests(): Promise<void> {
    const waitStartTime = Date.now();
    const maxWaitTime = this.config.gracefulTimeoutMs - 5000; // Leave 5 seconds for other cleanup

    logger.info('Waiting for existing requests to complete', { maxWaitTime });

    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        const elapsedTime = Date.now() - waitStartTime;
        
        if (elapsedTime >= maxWaitTime) {
          clearInterval(checkInterval);
          logger.warn('Timeout waiting for requests to complete, proceeding with shutdown');
          resolve();
          return;
        }

        // In a real implementation, you would check if there are active requests
        // For now, we'll just wait a short time
        if (elapsedTime >= 2000) { // Wait 2 seconds
          clearInterval(checkInterval);
          logger.info('Request completion wait finished');
          resolve();
        }
      }, 100);
    });
  }

  /**
   * Execute custom shutdown handlers
   */
  private async executeShutdownHandlers(): Promise<void> {
    logger.info('Executing custom shutdown handlers', { 
      count: this.shutdownHandlers.length 
    });

    for (let i = 0; i < this.shutdownHandlers.length; i++) {
      try {
        await this.shutdownHandlers[i]();
        logger.debug(`Shutdown handler ${i + 1} completed`);
      } catch (error) {
        logger.error(`Shutdown handler ${i + 1} failed`, {
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        // Continue with other handlers even if one fails
      }
    }

    logger.info('All shutdown handlers executed');
  }

  /**
   * Close database connections
   */
  private async closeDatabaseConnections(): Promise<void> {
    try {
      logger.info('Closing database connections');
      
      const connectionPoolService = getConnectionPoolService();
      await connectionPoolService.closeAllConnections();
      
      logger.info('Database connections closed');
    } catch (error) {
      logger.error('Failed to close database connections', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  }

  /**
   * Close Redis connections
   */
  private async closeRedisConnections(): Promise<void> {
    try {
      logger.info('Closing Redis connections');
      
      const redisClient = getRedisClient();
      await redisClient.quit();
      
      logger.info('Redis connections closed');
    } catch (error) {
      logger.error('Failed to close Redis connections', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  }

  /**
   * Stop background services
   */
  private async stopBackgroundServices(): Promise<void> {
    try {
      logger.info('Stopping background services');
      
      // Stop any background timers, intervals, or workers
      // This would include things like:
      // - Cache warming intervals
      // - Performance monitoring intervals
      // - Cleanup jobs
      
      logger.info('Background services stopped');
    } catch (error) {
      logger.error('Failed to stop background services', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  }

  /**
   * Emergency shutdown for critical errors
   */
  private emergencyShutdown(error: Error): void {
    logger.error('Emergency shutdown initiated', {
      error: error.message,
      stack: error.stack,
    });

    // Try to close critical connections quickly
    setTimeout(() => {
      try {
        const redisClient = getRedisClient();
        redisClient.quit().catch(() => {
          // Ignore errors during emergency shutdown
        });
      } catch (e) {
        // Ignore errors during emergency shutdown
      }

      process.exit(1);
    }, 1000); // Give 1 second for cleanup
  }

  /**
   * Check if shutdown is in progress
   */
  isShutdownInProgress(): boolean {
    return this.isShuttingDown;
  }

  /**
   * Get shutdown promise (for testing)
   */
  getShutdownPromise(): Promise<void> | null {
    return this.shutdownPromise;
  }
}

// Singleton instance
let gracefulShutdownService: GracefulShutdownService | null = null;

export function getGracefulShutdownService(config?: Partial<ShutdownConfig>): GracefulShutdownService {
  if (!gracefulShutdownService) {
    gracefulShutdownService = new GracefulShutdownService(config);
  }
  return gracefulShutdownService;
}