import { logger } from '../utils/logger';
import { DatabaseOptimizationService } from './DatabaseOptimizationService';

/**
 * Query monitoring and performance tracking service
 */
export class QueryMonitoringService {
  private dbOptimizationService: DatabaseOptimizationService;
  private queryMetrics: Map<string, QueryMetrics> = new Map();
  private slowQueryThreshold: number = 1000; // 1 second
  private isMonitoring: boolean = false;

  constructor() {
    this.dbOptimizationService = new DatabaseOptimizationService();
  }

  /**
   * Start query monitoring
   */
  startMonitoring(slowQueryThreshold: number = 1000): void {
    this.slowQueryThreshold = slowQueryThreshold;
    this.isMonitoring = true;
    logger.info('Query monitoring started', { slowQueryThreshold });
  }

  /**
   * Stop query monitoring
   */
  stopMonitoring(): void {
    this.isMonitoring = false;
    logger.info('Query monitoring stopped');
  }

  /**
   * Monitor a query execution
   */
  async monitorQuery<T>(
    queryName: string,
    queryFunction: () => Promise<T>,
    queryText?: string
  ): Promise<T> {
    if (!this.isMonitoring) {
      return queryFunction();
    }

    const startTime = Date.now();
    const queryId = this.generateQueryId(queryName);

    try {
      logger.debug('Query execution started', { queryName, queryId });

      const result = await queryFunction();
      const executionTime = Date.now() - startTime;

      // Record successful query
      this.recordQueryExecution(queryName, executionTime, true, queryText);

      // Log slow queries
      if (executionTime > this.slowQueryThreshold) {
        logger.warn('Slow query detected', {
          queryName,
          queryId,
          executionTime,
          threshold: this.slowQueryThreshold,
          queryText: queryText?.substring(0, 200) // Truncate for logging
        });
      }

      logger.debug('Query execution completed', { 
        queryName, 
        queryId, 
        executionTime 
      });

      return result;
    } catch (error) {
      const executionTime = Date.now() - startTime;
      
      // Record failed query
      this.recordQueryExecution(queryName, executionTime, false, queryText, error instanceof Error ? error.message : String(error));

      logger.error('Query execution failed', {
        queryName,
        queryId,
        executionTime,
        error: error instanceof Error ? error.message : String(error),
        queryText: queryText?.substring(0, 200)
      });

      throw error;
    }
  }

  /**
   * Record query execution metrics
   */
  private recordQueryExecution(
    queryName: string,
    executionTime: number,
    success: boolean,
    queryText?: string,
    errorMessage?: string
  ): void {
    const existing = this.queryMetrics.get(queryName);

    if (existing) {
      existing.totalExecutions++;
      existing.totalExecutionTime += executionTime;
      existing.averageExecutionTime = existing.totalExecutionTime / existing.totalExecutions;
      existing.maxExecutionTime = Math.max(existing.maxExecutionTime, executionTime);
      existing.minExecutionTime = Math.min(existing.minExecutionTime, executionTime);
      existing.lastExecuted = new Date();

      if (success) {
        existing.successfulExecutions++;
      } else {
        existing.failedExecutions++;
        existing.lastError = errorMessage;
      }

      if (executionTime > this.slowQueryThreshold) {
        existing.slowExecutions++;
      }
    } else {
      this.queryMetrics.set(queryName, {
        queryName,
        queryText,
        totalExecutions: 1,
        successfulExecutions: success ? 1 : 0,
        failedExecutions: success ? 0 : 1,
        slowExecutions: executionTime > this.slowQueryThreshold ? 1 : 0,
        totalExecutionTime: executionTime,
        averageExecutionTime: executionTime,
        maxExecutionTime: executionTime,
        minExecutionTime: executionTime,
        firstExecuted: new Date(),
        lastExecuted: new Date(),
        lastError: errorMessage
      });
    }
  }

  /**
   * Get query metrics for a specific query
   */
  getQueryMetrics(queryName: string): QueryMetrics | null {
    return this.queryMetrics.get(queryName) || null;
  }

  /**
   * Get all query metrics
   */
  getAllQueryMetrics(): QueryMetrics[] {
    return Array.from(this.queryMetrics.values());
  }

  /**
   * Get slow queries report
   */
  getSlowQueriesReport(): SlowQueryReport {
    const allMetrics = this.getAllQueryMetrics();
    const slowQueries = allMetrics
      .filter(metric => metric.slowExecutions > 0)
      .sort((a, b) => b.averageExecutionTime - a.averageExecutionTime);

    return {
      threshold: this.slowQueryThreshold,
      totalSlowQueries: slowQueries.length,
      queries: slowQueries.map(metric => ({
        queryName: metric.queryName,
        averageExecutionTime: metric.averageExecutionTime,
        maxExecutionTime: metric.maxExecutionTime,
        slowExecutions: metric.slowExecutions,
        totalExecutions: metric.totalExecutions,
        slowPercentage: (metric.slowExecutions / metric.totalExecutions) * 100
      })),
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Get performance summary
   */
  getPerformanceSummary(): PerformanceSummary {
    const allMetrics = this.getAllQueryMetrics();
    
    if (allMetrics.length === 0) {
      return {
        totalQueries: 0,
        totalExecutions: 0,
        averageExecutionTime: 0,
        slowQueries: 0,
        failedQueries: 0,
        successRate: 0,
        generatedAt: new Date().toISOString()
      };
    }

    const totalExecutions = allMetrics.reduce((sum, m) => sum + m.totalExecutions, 0);
    const totalExecutionTime = allMetrics.reduce((sum, m) => sum + m.totalExecutionTime, 0);
    const totalSlowExecutions = allMetrics.reduce((sum, m) => sum + m.slowExecutions, 0);
    const totalFailedExecutions = allMetrics.reduce((sum, m) => sum + m.failedExecutions, 0);
    const totalSuccessfulExecutions = allMetrics.reduce((sum, m) => sum + m.successfulExecutions, 0);

    return {
      totalQueries: allMetrics.length,
      totalExecutions,
      averageExecutionTime: totalExecutionTime / totalExecutions,
      slowQueries: totalSlowExecutions,
      failedQueries: totalFailedExecutions,
      successRate: (totalSuccessfulExecutions / totalExecutions) * 100,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Analyze query performance and get recommendations
   */
  async analyzeQueryPerformance(queryName: string): Promise<QueryAnalysis> {
    const metrics = this.getQueryMetrics(queryName);
    
    if (!metrics) {
      return {
        queryName,
        analysis: 'No metrics available for this query',
        recommendations: ['Execute the query to collect performance data'],
        performanceScore: 0
      };
    }

    const recommendations: string[] = [];
    let performanceScore = 100;

    // Analyze execution time
    if (metrics.averageExecutionTime > this.slowQueryThreshold) {
      recommendations.push('Query execution time is above threshold - consider optimization');
      performanceScore -= 30;
    }

    // Analyze failure rate
    const failureRate = (metrics.failedExecutions / metrics.totalExecutions) * 100;
    if (failureRate > 5) {
      recommendations.push(`High failure rate (${failureRate.toFixed(1)}%) - investigate error causes`);
      performanceScore -= 20;
    }

    // Analyze slow query percentage
    const slowPercentage = (metrics.slowExecutions / metrics.totalExecutions) * 100;
    if (slowPercentage > 10) {
      recommendations.push(`${slowPercentage.toFixed(1)}% of executions are slow - consider adding indexes`);
      performanceScore -= 25;
    }

    // Analyze execution time variance
    const timeVariance = metrics.maxExecutionTime - metrics.minExecutionTime;
    if (timeVariance > metrics.averageExecutionTime * 2) {
      recommendations.push('High execution time variance - query performance is inconsistent');
      performanceScore -= 15;
    }

    // Get database-level analysis if query text is available
    let dbAnalysis = null;
    if (metrics.queryText) {
      try {
        dbAnalysis = await this.dbOptimizationService.analyzeQueryPerformance(metrics.queryText);
        if (dbAnalysis.suggestions.length > 0) {
          recommendations.push(...dbAnalysis.suggestions);
        }
      } catch (error) {
        logger.warn('Database query analysis failed', { error, queryName });
      }
    }

    if (recommendations.length === 0) {
      recommendations.push('Query performance is optimal');
    }

    return {
      queryName,
      metrics,
      analysis: this.generateAnalysisText(metrics),
      recommendations,
      performanceScore: Math.max(0, performanceScore),
      databaseAnalysis: dbAnalysis
    };
  }

  /**
   * Generate analysis text for query metrics
   */
  private generateAnalysisText(metrics: QueryMetrics): string {
    const failureRate = (metrics.failedExecutions / metrics.totalExecutions) * 100;
    const slowPercentage = (metrics.slowExecutions / metrics.totalExecutions) * 100;

    return `Query executed ${metrics.totalExecutions} times with ${metrics.averageExecutionTime.toFixed(2)}ms average execution time. ` +
           `Failure rate: ${failureRate.toFixed(1)}%, Slow executions: ${slowPercentage.toFixed(1)}%. ` +
           `Execution time range: ${metrics.minExecutionTime}ms - ${metrics.maxExecutionTime}ms.`;
  }

  /**
   * Generate unique query ID
   */
  private generateQueryId(queryName: string): string {
    return `${queryName}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Clear metrics (useful for testing or periodic cleanup)
   */
  clearMetrics(): void {
    this.queryMetrics.clear();
    logger.info('Query metrics cleared');
  }

  /**
   * Export metrics to JSON
   */
  exportMetrics(): string {
    const data = {
      metrics: Array.from(this.queryMetrics.values()),
      summary: this.getPerformanceSummary(),
      slowQueries: this.getSlowQueriesReport(),
      exportedAt: new Date().toISOString()
    };

    return JSON.stringify(data, null, 2);
  }
}

// Type definitions
export interface QueryMetrics {
  queryName: string;
  queryText?: string;
  totalExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  slowExecutions: number;
  totalExecutionTime: number;
  averageExecutionTime: number;
  maxExecutionTime: number;
  minExecutionTime: number;
  firstExecuted: Date;
  lastExecuted: Date;
  lastError?: string;
}

export interface SlowQueryReport {
  threshold: number;
  totalSlowQueries: number;
  queries: Array<{
    queryName: string;
    averageExecutionTime: number;
    maxExecutionTime: number;
    slowExecutions: number;
    totalExecutions: number;
    slowPercentage: number;
  }>;
  generatedAt: string;
}

export interface PerformanceSummary {
  totalQueries: number;
  totalExecutions: number;
  averageExecutionTime: number;
  slowQueries: number;
  failedQueries: number;
  successRate: number;
  generatedAt: string;
}

export interface QueryAnalysis {
  queryName: string;
  metrics?: QueryMetrics;
  analysis: string;
  recommendations: string[];
  performanceScore: number;
  databaseAnalysis?: any;
}

// Singleton instance
let queryMonitoringService: QueryMonitoringService | null = null;

export function getQueryMonitoringService(): QueryMonitoringService {
  if (!queryMonitoringService) {
    queryMonitoringService = new QueryMonitoringService();
  }
  return queryMonitoringService;
}