import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';
import { v4 as uuidv4 } from 'uuid';

export interface AppError extends Error {
  statusCode?: number;
  code?: string;
  isOperational?: boolean;
  correlationId?: string;
  context?: Record<string, any>;
}

export class CustomError extends Error implements AppError {
  public statusCode: number;
  public code: string;
  public isOperational: boolean;
  public correlationId: string;
  public context?: Record<string, any>;

  constructor(
    message: string, 
    statusCode: number = 500, 
    code: string = 'INTERNAL_ERROR',
    context?: Record<string, any>
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    this.correlationId = uuidv4();
    this.context = context;

    Error.captureStackTrace(this, this.constructor);
  }
}

// Specific error classes for different scenarios
export class ValidationError extends CustomError {
  constructor(message: string, context?: Record<string, any>) {
    super(message, 400, 'VALIDATION_ERROR', context);
  }
}

export class AuthenticationError extends CustomError {
  constructor(message: string = 'Authentication failed', context?: Record<string, any>) {
    super(message, 401, 'AUTHENTICATION_ERROR', context);
  }
}

export class AuthorizationError extends CustomError {
  constructor(message: string = 'Access denied', context?: Record<string, any>) {
    super(message, 403, 'AUTHORIZATION_ERROR', context);
  }
}

export class NotFoundError extends CustomError {
  constructor(message: string = 'Resource not found', context?: Record<string, any>) {
    super(message, 404, 'NOT_FOUND', context);
  }
}

export class ConflictError extends CustomError {
  constructor(message: string, context?: Record<string, any>) {
    super(message, 409, 'CONFLICT_ERROR', context);
  }
}

export class RateLimitError extends CustomError {
  constructor(message: string = 'Rate limit exceeded', context?: Record<string, any>) {
    super(message, 429, 'RATE_LIMIT_ERROR', context);
  }
}

export class ExternalServiceError extends CustomError {
  constructor(message: string, service: string, context?: Record<string, any>) {
    super(message, 502, 'EXTERNAL_SERVICE_ERROR', { service, ...context });
  }
}

export class DatabaseError extends CustomError {
  constructor(message: string, operation: string, context?: Record<string, any>) {
    super(message, 500, 'DATABASE_ERROR', { operation, ...context });
  }
}

// Correlation ID middleware
export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const correlationId = (req.headers['x-correlation-id'] as string) || uuidv4();
  req.headers['x-correlation-id'] = correlationId;
  res.setHeader('x-correlation-id', correlationId);
  
  // Add correlation ID to request object for easy access
  (req as any).correlationId = correlationId;
  
  next();
}

// Enhanced error handler with structured logging and monitoring
export function errorHandler(
  error: AppError,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  const statusCode = error.statusCode || 500;
  const code = error.code || 'INTERNAL_ERROR';
  const message = error.message || 'Internal server error';
  const correlationId = (req as any).correlationId || error.correlationId || uuidv4();

  // Enhanced error logging with structured data
  const errorLog = {
    correlationId,
    error: {
      message: error.message,
      stack: error.stack,
      code,
      statusCode,
      isOperational: error.isOperational,
      context: error.context,
    },
    request: {
      method: req.method,
      url: req.url,
      path: req.path,
      query: req.query,
      params: req.params,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      userId: (req as any).user?.userId,
      timestamp: new Date().toISOString(),
    },
    performance: {
      responseTime: Date.now() - (req as any).startTime,
      memoryUsage: process.memoryUsage(),
    },
  };

  // Log based on severity
  if (statusCode >= 500) {
    logger.error('Server error occurred', errorLog);
    
    // Send alert for critical errors (in production, this could integrate with monitoring services)
    if (process.env.NODE_ENV === 'production') {
      sendErrorAlert(errorLog);
    }
  } else if (statusCode >= 400) {
    logger.warn('Client error occurred', errorLog);
  } else {
    logger.info('Request completed with error', errorLog);
  }

  // Don't expose internal errors in production
  const isProduction = process.env.NODE_ENV === 'production';
  const responseMessage = isProduction && statusCode === 500 
    ? 'Internal server error' 
    : message;

  // Enhanced error response
  const errorResponse = {
    success: false,
    error: {
      code,
      message: responseMessage,
      correlationId,
      timestamp: new Date().toISOString(),
      ...(error.context && !isProduction ? { context: error.context } : {}),
      ...(isProduction ? {} : { stack: error.stack }),
    },
  };

  res.status(statusCode).json(errorResponse);
}

// Error alert function (placeholder for integration with monitoring services)
function sendErrorAlert(errorLog: any): void {
  // In a real implementation, this would integrate with services like:
  // - Sentry
  // - DataDog
  // - New Relic
  // - PagerDuty
  // - Slack/Teams notifications
  
  logger.error('CRITICAL ERROR ALERT', {
    alert: true,
    severity: 'critical',
    ...errorLog,
  });
}

// Request timing middleware
export function requestTimingMiddleware(req: Request, res: Response, next: NextFunction): void {
  (req as any).startTime = Date.now();
  
  // Log request completion
  res.on('finish', () => {
    const responseTime = Date.now() - (req as any).startTime;
    const correlationId = (req as any).correlationId;
    
    logger.info('Request completed', {
      correlationId,
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      responseTime,
      contentLength: res.get('content-length'),
      userAgent: req.get('User-Agent'),
      ip: req.ip,
      userId: (req as any).user?.userId,
    });
  });
  
  next();
}

// Async error wrapper with enhanced error handling
export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch((error) => {
      // Enhance error with correlation ID if not present
      if (!error.correlationId) {
        error.correlationId = (req as any).correlationId;
      }
      
      // Add request context to error
      if (!error.context) {
        error.context = {
          method: req.method,
          url: req.url,
          userId: (req as any).user?.userId,
        };
      }
      
      next(error);
    });
  };
}

// Unhandled promise rejection handler
export function setupUnhandledRejectionHandler(): void {
  process.on('unhandledRejection', (reason: any, promise: Promise<any>) => {
    logger.error('Unhandled Promise Rejection', {
      reason: reason?.message || reason,
      stack: reason?.stack,
      promise: promise.toString(),
      timestamp: new Date().toISOString(),
    });
    
    // In production, you might want to exit the process
    if (process.env.NODE_ENV === 'production') {
      logger.error('Shutting down due to unhandled promise rejection');
      process.exit(1);
    }
  });
}

// Uncaught exception handler
export function setupUncaughtExceptionHandler(): void {
  process.on('uncaughtException', (error: Error) => {
    logger.error('Uncaught Exception', {
      message: error.message,
      stack: error.stack,
      timestamp: new Date().toISOString(),
    });
    
    // Always exit on uncaught exceptions
    logger.error('Shutting down due to uncaught exception');
    process.exit(1);
  });
}