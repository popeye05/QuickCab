import express, { Request, Response, NextFunction } from 'express';
import { DatabaseOptimizationService } from '../services/DatabaseOptimizationService';
import { getConnectionPoolService } from '../services/ConnectionPoolService';
import { getQueryMonitoringService } from '../services/QueryMonitoringService';
import { authMiddleware, AuthenticatedRequest } from '../middleware/auth';
import { CustomError } from '../middleware/errorHandler';
import { logger } from '../utils/logger';

const router = express.Router();

// Initialize services
const dbOptimizationService = new DatabaseOptimizationService();
const connectionPoolService = getConnectionPoolService();
const queryMonitoringService = getQueryMonitoringService();

// Middleware to check admin permissions (simplified for demo)
const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  // In a real application, you would check user roles/permissions
  // For now, we'll just check if the user is authenticated
  if (!req.user) {
    throw new CustomError('Admin access required', 403);
  }
  next();
};

/**
 * @route GET /api/admin/database/stats
 * @desc Get database performance statistics
 * @access Admin
 */
router.get('/database/stats', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const stats = await dbOptimizationService.getPerformanceStats();
    
    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    logger.error('Failed to get database stats', { error });
    throw new CustomError('Failed to retrieve database statistics', 500);
  }
});

/**
 * @route POST /api/admin/database/optimize
 * @desc Create optimization indexes and optimize tables
 * @access Admin
 */
router.post('/database/optimize', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    // Create optimization indexes
    await dbOptimizationService.createOptimizationIndexes();
    
    // Optimize tables
    await dbOptimizationService.optimizeTables();
    
    res.json({
      success: true,
      message: 'Database optimization completed successfully'
    });
  } catch (error) {
    logger.error('Database optimization failed', { error });
    throw new CustomError('Database optimization failed', 500);
  }
});

/**
 * @route GET /api/admin/database/connections
 * @desc Get connection pool statistics
 * @access Admin
 */
router.get('/database/connections', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const connectionStats = await connectionPoolService.getConnectionStats();
    const performanceMetrics = await connectionPoolService.getPerformanceMetrics();
    const monitoringStatus = connectionPoolService.getMonitoringStatus();
    
    res.json({
      success: true,
      data: {
        connectionStats,
        performanceMetrics,
        monitoringStatus
      }
    });
  } catch (error) {
    logger.error('Failed to get connection stats', { error });
    throw new CustomError('Failed to retrieve connection statistics', 500);
  }
});

/**
 * @route POST /api/admin/database/connections/monitor
 * @desc Start or stop connection monitoring
 * @access Admin
 */
router.post('/database/connections/monitor', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { action, intervalMs } = req.body;
    
    if (action === 'start') {
      connectionPoolService.startMonitoring(intervalMs || 60000);
      res.json({
        success: true,
        message: 'Connection monitoring started'
      });
    } else if (action === 'stop') {
      connectionPoolService.stopMonitoring();
      res.json({
        success: true,
        message: 'Connection monitoring stopped'
      });
    } else {
      throw new CustomError('Invalid action. Use "start" or "stop"', 400);
    }
  } catch (error) {
    logger.error('Failed to control connection monitoring', { error });
    throw new CustomError('Failed to control connection monitoring', 500);
  }
});

/**
 * @route GET /api/admin/database/queries
 * @desc Get query performance metrics
 * @access Admin
 */
router.get('/database/queries', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { queryName } = req.query;
    
    if (queryName && typeof queryName === 'string') {
      const metrics = queryMonitoringService.getQueryMetrics(queryName);
      const analysis = await queryMonitoringService.analyzeQueryPerformance(queryName);
      
      res.json({
        success: true,
        data: {
          metrics,
          analysis
        }
      });
    } else {
      const allMetrics = queryMonitoringService.getAllQueryMetrics();
      const summary = queryMonitoringService.getPerformanceSummary();
      const slowQueries = queryMonitoringService.getSlowQueriesReport();
      
      res.json({
        success: true,
        data: {
          metrics: allMetrics,
          summary,
          slowQueries
        }
      });
    }
  } catch (error) {
    logger.error('Failed to get query metrics', { error });
    throw new CustomError('Failed to retrieve query metrics', 500);
  }
});

/**
 * @route POST /api/admin/database/queries/monitor
 * @desc Start or stop query monitoring
 * @access Admin
 */
router.post('/database/queries/monitor', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { action, slowQueryThreshold } = req.body;
    
    if (action === 'start') {
      queryMonitoringService.startMonitoring(slowQueryThreshold || 1000);
      res.json({
        success: true,
        message: 'Query monitoring started'
      });
    } else if (action === 'stop') {
      queryMonitoringService.stopMonitoring();
      res.json({
        success: true,
        message: 'Query monitoring stopped'
      });
    } else {
      throw new CustomError('Invalid action. Use "start" or "stop"', 400);
    }
  } catch (error) {
    logger.error('Failed to control query monitoring', { error });
    throw new CustomError('Failed to control query monitoring', 500);
  }
});

/**
 * @route POST /api/admin/database/analyze
 * @desc Analyze a specific query
 * @access Admin
 */
router.post('/database/analyze', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { query } = req.body;
    
    if (!query || typeof query !== 'string') {
      throw new CustomError('Query text is required', 400);
    }
    
    const analysis = await dbOptimizationService.analyzeQueryPerformance(query);
    
    res.json({
      success: true,
      data: analysis
    });
  } catch (error) {
    logger.error('Query analysis failed', { error });
    throw new CustomError('Query analysis failed', 500);
  }
});

/**
 * @route POST /api/admin/database/cleanup
 * @desc Clean up old ride history data
 * @access Admin
 */
router.post('/database/cleanup', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { daysToKeep } = req.body;
    
    const deletedCount = await dbOptimizationService.cleanupOldRideHistory(daysToKeep || 365);
    
    res.json({
      success: true,
      message: `Cleanup completed. Deleted ${deletedCount} old records.`,
      data: {
        deletedCount,
        daysToKeep: daysToKeep || 365
      }
    });
  } catch (error) {
    logger.error('Database cleanup failed', { error });
    throw new CustomError('Database cleanup failed', 500);
  }
});

/**
 * @route GET /api/admin/database/recommendations
 * @desc Get performance optimization recommendations
 * @access Admin
 */
router.get('/database/recommendations', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    // Get recommendations from database functions
    const { data, error } = await dbOptimizationService['supabase'].rpc('get_performance_recommendations');
    
    if (error) {
      logger.warn('Failed to get database recommendations', { error });
    }
    
    // Get query-level recommendations
    const queryMetrics = queryMonitoringService.getAllQueryMetrics();
    const queryRecommendations = await Promise.all(
      queryMetrics.slice(0, 5).map(async (metric) => {
        const analysis = await queryMonitoringService.analyzeQueryPerformance(metric.queryName);
        return {
          queryName: metric.queryName,
          recommendations: analysis.recommendations,
          performanceScore: analysis.performanceScore
        };
      })
    );
    
    res.json({
      success: true,
      data: {
        databaseRecommendations: data || [],
        queryRecommendations,
        generatedAt: new Date().toISOString()
      }
    });
  } catch (error) {
    logger.error('Failed to get recommendations', { error });
    throw new CustomError('Failed to retrieve recommendations', 500);
  }
});

/**
 * @route GET /api/admin/database/health
 * @desc Get overall database health status
 * @access Admin
 */
router.get('/database/health', authMiddleware, requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const healthCheck = await connectionPoolService.testConnection();
    const performanceMetrics = await connectionPoolService.getPerformanceMetrics();
    const querySummary = queryMonitoringService.getPerformanceSummary();
    
    // Calculate overall health score
    let healthScore = 100;
    const issues: string[] = [];
    
    if (!healthCheck.healthy) {
      healthScore -= 50;
      issues.push('Database connection is unhealthy');
    }
    
    if (healthCheck.responseTime > 1000) {
      healthScore -= 20;
      issues.push('High database response time');
    }
    
    if (querySummary.successRate < 95) {
      healthScore -= 15;
      issues.push('Low query success rate');
    }
    
    if (querySummary.averageExecutionTime > 500) {
      healthScore -= 10;
      issues.push('High average query execution time');
    }
    
    const status = healthScore >= 80 ? 'healthy' : healthScore >= 60 ? 'warning' : 'critical';
    
    res.json({
      success: true,
      data: {
        status,
        healthScore,
        issues,
        healthCheck,
        performanceMetrics,
        querySummary,
        checkedAt: new Date().toISOString()
      }
    });
  } catch (error) {
    logger.error('Health check failed', { error });
    res.json({
      success: true,
      data: {
        status: 'error',
        healthScore: 0,
        issues: ['Health check failed'],
        error: error instanceof Error ? error.message : 'Unknown error',
        checkedAt: new Date().toISOString()
      }
    });
  }
});

export { router as adminRouter };