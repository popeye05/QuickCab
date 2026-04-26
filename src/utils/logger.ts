import winston from 'winston';
import { config } from '../config/config';

// Custom log format with correlation ID support
const logFormat = winston.format.combine(
  winston.format.timestamp({
    format: 'YYYY-MM-DD HH:mm:ss.SSS',
  }),
  winston.format.errors({ stack: true }),
  winston.format.json(),
  winston.format.printf((info) => {
    const { timestamp, level, message, correlationId, ...meta } = info;
    
    const logEntry: any = {
      timestamp,
      level: level.toUpperCase(),
      message,
      ...meta,
    };
    
    if (correlationId) {
      logEntry.correlationId = correlationId;
    }
    
    return JSON.stringify(logEntry, null, 2);
  })
);

// Console format for development
const consoleFormat = winston.format.combine(
  winston.format.timestamp({
    format: 'HH:mm:ss',
  }),
  winston.format.colorize(),
  winston.format.printf((info) => {
    const { timestamp, level, message, correlationId, ...meta } = info;
    const correlationStr = correlationId && typeof correlationId === 'string' ? `[${correlationId.slice(0, 8)}]` : '';
    const metaStr = Object.keys(meta).length > 0 ? `\n${JSON.stringify(meta, null, 2)}` : '';
    
    return `${timestamp} ${level} ${correlationStr} ${message}${metaStr}`;
  })
);

// Create logger instance with enhanced configuration
const winstonLogger = winston.createLogger({
  level: config.logging.level,
  format: logFormat,
  defaultMeta: {
    service: 'quickcab-backend',
    environment: config.nodeEnv,
    version: process.env.npm_package_version || '1.0.0',
    hostname: require('os').hostname(),
    pid: process.pid,
  },
  transports: [
    // Console transport for development
    new winston.transports.Console({
      format: config.nodeEnv === 'production' ? logFormat : consoleFormat,
      level: config.nodeEnv === 'production' ? 'info' : 'debug',
    }),
  ],
});

// Add file transports for production
if (config.nodeEnv === 'production') {
  // General application logs
  winstonLogger.add(
    new winston.transports.File({
      filename: config.logging.file || 'logs/app.log',
      maxsize: 10485760, // 10MB
      maxFiles: 10,
      tailable: true,
    })
  );
  
  // Combined logs (all levels)
  winstonLogger.add(
    new winston.transports.File({
      filename: 'logs/combined.log',
      maxsize: 10485760, // 10MB
      maxFiles: 5,
      tailable: true,
    })
  );
}

// Error-specific file transport (always enabled)
winstonLogger.add(
  new winston.transports.File({
    filename: 'logs/error.log',
    level: 'error',
    maxsize: 10485760, // 10MB
    maxFiles: 10,
    tailable: true,
  })
);

// Performance logs for monitoring
winstonLogger.add(
  new winston.transports.File({
    filename: 'logs/performance.log',
    level: 'info',
    maxsize: 5242880, // 5MB
    maxFiles: 5,
    tailable: true,
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.json(),
      winston.format.printf((info) => {
        // Only log performance-related entries
        if (info.responseTime || info.performance || info.metrics) {
          return JSON.stringify(info);
        }
        return '';
      })
    ),
  })
);

// Enhanced logger with correlation ID support
class EnhancedLogger {
  private winston: winston.Logger;

  constructor(winstonLoggerInstance: winston.Logger) {
    this.winston = winstonLoggerInstance;
  }

  private formatMessage(level: string, message: string, meta: any = {}, correlationId?: string) {
    return this.winston.log(level, message, {
      ...meta,
      ...(correlationId && { correlationId }),
    });
  }

  debug(message: string, meta?: any, correlationId?: string) {
    return this.formatMessage('debug', message, meta, correlationId);
  }

  info(message: string, meta?: any, correlationId?: string) {
    return this.formatMessage('info', message, meta, correlationId);
  }

  warn(message: string, meta?: any, correlationId?: string) {
    return this.formatMessage('warn', message, meta, correlationId);
  }

  error(message: string, meta?: any, correlationId?: string) {
    return this.formatMessage('error', message, meta, correlationId);
  }

  // Performance logging
  performance(message: string, metrics: any, correlationId?: string) {
    return this.formatMessage('info', message, {
      performance: true,
      metrics,
      timestamp: new Date().toISOString(),
    }, correlationId);
  }

  // Security logging
  security(message: string, meta?: any, correlationId?: string) {
    return this.formatMessage('warn', message, {
      security: true,
      ...meta,
    }, correlationId);
  }

  // Audit logging
  audit(message: string, meta?: any, correlationId?: string) {
    return this.formatMessage('info', message, {
      audit: true,
      ...meta,
    }, correlationId);
  }

  // Business logic logging
  business(message: string, meta?: any, correlationId?: string) {
    return this.formatMessage('info', message, {
      business: true,
      ...meta,
    }, correlationId);
  }
}

// Create enhanced logger instance
const enhancedLogger = new EnhancedLogger(winstonLogger);

// Health check for logging system
export function loggerHealthCheck(): boolean {
  try {
    winstonLogger.info('Logger health check', { healthCheck: true });
    return true;
  } catch (error) {
    console.error('Logger health check failed:', error);
    return false;
  }
}

// Log rotation and cleanup
export function setupLogRotation(): void {
  // This would typically be handled by external tools like logrotate
  // or by using winston-daily-rotate-file transport
  winstonLogger.info('Log rotation setup completed');
}

// Export the enhanced logger as the main logger
export const logger = enhancedLogger;
export { winstonLogger };
export default enhancedLogger;