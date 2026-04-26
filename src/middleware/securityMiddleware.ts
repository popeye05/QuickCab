import { Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { logger } from '../utils/logger';
import { CustomError } from './errorHandler';
import { config } from '../config/config';

/**
 * Input sanitization middleware
 */
export function inputSanitizationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const correlationId = (req as any).correlationId;

  try {
    // Sanitize request body
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizeObject(req.body);
    }

    // Sanitize query parameters
    if (req.query && typeof req.query === 'object') {
      req.query = sanitizeObject(req.query);
    }

    // Sanitize URL parameters
    if (req.params && typeof req.params === 'object') {
      req.params = sanitizeObject(req.params);
    }

    next();
  } catch (error) {
    logger.security('Input sanitization failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
      path: req.path,
      method: req.method,
    }, correlationId);

    next(new CustomError('Invalid input data', 400, 'INVALID_INPUT'));
  }
}

/**
 * Sanitize object recursively
 */
function sanitizeObject(obj: any): any {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj === 'string') {
    return sanitizeString(obj);
  }

  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeObject(item));
  }

  if (typeof obj === 'object') {
    const sanitized: any = {};
    for (const [key, value] of Object.entries(obj)) {
      const sanitizedKey = sanitizeString(key);
      sanitized[sanitizedKey] = sanitizeObject(value);
    }
    return sanitized;
  }

  return obj;
}

/**
 * Sanitize string input
 */
function sanitizeString(str: string): string {
  if (typeof str !== 'string') {
    return str;
  }

  // Remove potential XSS patterns
  return str
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '') // Remove script tags
    .replace(/javascript:/gi, '') // Remove javascript: protocol
    .replace(/on\w+\s*=/gi, '') // Remove event handlers
    .replace(/data:/gi, '') // Remove data: protocol
    .replace(/vbscript:/gi, '') // Remove vbscript: protocol
    .trim();
}

/**
 * Request validation middleware
 */
export function requestValidationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const correlationId = (req as any).correlationId;

  try {
    // Validate content type for POST/PUT requests
    if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
      const contentType = req.get('Content-Type');
      
      if (!contentType || (!contentType.includes('application/json') && !contentType.includes('application/x-www-form-urlencoded'))) {
        logger.security('Invalid content type', {
          contentType,
          method: req.method,
          path: req.path,
        }, correlationId);

        return next(new CustomError('Invalid content type', 400, 'INVALID_CONTENT_TYPE'));
      }
    }

    // Validate request size
    const contentLength = req.get('Content-Length');
    if (contentLength && parseInt(contentLength) > 10 * 1024 * 1024) { // 10MB limit
      logger.security('Request too large', {
        contentLength,
        path: req.path,
        method: req.method,
      }, correlationId);

      return next(new CustomError('Request entity too large', 413, 'REQUEST_TOO_LARGE'));
    }

    // Validate required headers (skip in test environment)
    if (process.env.NODE_ENV !== 'test' && !req.get('User-Agent')) {
      logger.security('Missing User-Agent header', {
        path: req.path,
        method: req.method,
        ip: req.ip,
      }, correlationId);

      return next(new CustomError('Missing required headers', 400, 'MISSING_HEADERS'));
    }

    next();
  } catch (error) {
    logger.error('Request validation failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
      path: req.path,
      method: req.method,
    }, correlationId);

    next(new CustomError('Request validation failed', 400, 'VALIDATION_ERROR'));
  }
}

/**
 * Security headers middleware (enhanced helmet configuration)
 */
export const securityHeadersMiddleware = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      scriptSrc: ["'self'"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      manifestSrc: ["'self'"],
      workerSrc: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: { policy: "require-corp" },
  crossOriginOpenerPolicy: { policy: "same-origin" },
  crossOriginResourcePolicy: { policy: "cross-origin" },
  dnsPrefetchControl: { allow: false },
  frameguard: { action: 'deny' },
  hidePoweredBy: true,
  hsts: {
    maxAge: 31536000, // 1 year
    includeSubDomains: true,
    preload: true,
  },
  ieNoOpen: true,
  noSniff: true,
  originAgentCluster: true,
  permittedCrossDomainPolicies: false,
  referrerPolicy: { policy: "no-referrer" },
  xssFilter: true,
});

/**
 * Advanced rate limiting with different tiers
 */
export const createRateLimiters = () => {
  // General API rate limiter
  const generalLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs, // 15 minutes
    max: config.rateLimit.maxRequests, // 100 requests per window
    message: {
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests, please try again later',
        timestamp: new Date().toISOString(),
      },
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const correlationId = (req as any).correlationId;
      
      logger.security('General rate limit exceeded', {
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        path: req.path,
        method: req.method,
      }, correlationId);

      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests, please try again later',
          timestamp: new Date().toISOString(),
          correlationId,
        },
      });
    },
  });

  // Strict rate limiter for authentication endpoints
  const authLimiter = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 minute (relaxed for development)
    max: 100, // 100 attempts per window (relaxed for development)
    message: {
      success: false,
      error: {
        code: 'AUTH_RATE_LIMIT_EXCEEDED',
        message: 'Too many authentication attempts, please try again later',
        timestamp: new Date().toISOString(),
      },
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const correlationId = (req as any).correlationId;
      
      logger.security('Authentication rate limit exceeded', {
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        path: req.path,
        method: req.method,
      }, correlationId);

      res.status(429).json({
        success: false,
        error: {
          code: 'AUTH_RATE_LIMIT_EXCEEDED',
          message: 'Too many authentication attempts, please try again later',
          timestamp: new Date().toISOString(),
          correlationId,
        },
      });
    },
  });

  // Aggressive rate limiter for sensitive operations
  const sensitiveLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 10, // 10 requests per hour
    message: {
      success: false,
      error: {
        code: 'SENSITIVE_RATE_LIMIT_EXCEEDED',
        message: 'Too many sensitive operations, please try again later',
        timestamp: new Date().toISOString(),
      },
    },
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      const correlationId = (req as any).correlationId;
      
      logger.security('Sensitive operation rate limit exceeded', {
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        path: req.path,
        method: req.method,
      }, correlationId);

      res.status(429).json({
        success: false,
        error: {
          code: 'SENSITIVE_RATE_LIMIT_EXCEEDED',
          message: 'Too many sensitive operations, please try again later',
          timestamp: new Date().toISOString(),
          correlationId,
        },
      });
    },
  });

  return {
    general: generalLimiter,
    auth: authLimiter,
    sensitive: sensitiveLimiter,
  };
};

/**
 * IP whitelist/blacklist middleware
 */
export function ipFilterMiddleware(req: Request, res: Response, next: NextFunction): void {
  const correlationId = (req as any).correlationId;
  const clientIp = req.ip || req.connection.remoteAddress || 'unknown';

  // In production, you would load these from a database or configuration
  const blacklistedIPs = process.env.BLACKLISTED_IPS?.split(',') || [];
  const whitelistedIPs = process.env.WHITELISTED_IPS?.split(',') || [];

  // Check blacklist
  if (clientIp && blacklistedIPs.includes(clientIp)) {
    logger.security('Blocked request from blacklisted IP', {
      ip: clientIp,
      path: req.path,
      method: req.method,
      userAgent: req.get('User-Agent'),
    }, correlationId);

    res.status(403).json({
      success: false,
      error: {
        code: 'IP_BLOCKED',
        message: 'Access denied',
        timestamp: new Date().toISOString(),
        correlationId,
      },
    });
    return;
  }

  // If whitelist is configured, check it
  if (whitelistedIPs.length > 0 && clientIp && !whitelistedIPs.includes(clientIp)) {
    logger.security('Blocked request from non-whitelisted IP', {
      ip: clientIp,
      path: req.path,
      method: req.method,
      userAgent: req.get('User-Agent'),
    }, correlationId);

    res.status(403).json({
      success: false,
      error: {
        code: 'IP_NOT_WHITELISTED',
        message: 'Access denied',
        timestamp: new Date().toISOString(),
        correlationId,
      },
    });
    return;
  }

  next();
}

/**
 * Request logging for security monitoring
 */
export function securityLoggingMiddleware(req: Request, res: Response, next: NextFunction): void {
  const correlationId = (req as any).correlationId;

  // Log potentially suspicious requests
  const suspiciousPatterns = [
    /\.\./,  // Directory traversal
    /<script/i,  // XSS attempts
    /union.*select/i,  // SQL injection
    /javascript:/i,  // JavaScript protocol
    /data:/i,  // Data protocol
    /vbscript:/i,  // VBScript protocol
  ];

  const requestData = JSON.stringify({
    body: req.body,
    query: req.query,
    params: req.params,
  });

  const isSuspicious = suspiciousPatterns.some(pattern => pattern.test(requestData));

  if (isSuspicious) {
    logger.security('Suspicious request detected', {
      ip: req.ip,
      method: req.method,
      path: req.path,
      userAgent: req.get('User-Agent'),
      body: req.body,
      query: req.query,
      params: req.params,
    }, correlationId);
  }

  // Log all authentication attempts
  if (req.path.includes('/auth/')) {
    logger.security('Authentication attempt', {
      ip: req.ip,
      method: req.method,
      path: req.path,
      userAgent: req.get('User-Agent'),
      timestamp: new Date().toISOString(),
    }, correlationId);
  }

  next();
}

/**
 * Data encryption utilities
 */
export class DataEncryption {
  private static readonly algorithm = 'aes-256-gcm';
  private static readonly keyLength = 32;
  private static readonly ivLength = 16;
  private static readonly tagLength = 16;

  /**
   * Encrypt sensitive data
   */
  static encrypt(text: string, key: string): string {
    try {
      const crypto = require('crypto');
      const keyBuffer = crypto.scryptSync(key, 'salt', DataEncryption.keyLength);
      const iv = crypto.randomBytes(DataEncryption.ivLength);
      
      const cipher = crypto.createCipher(DataEncryption.algorithm, keyBuffer, iv);
      
      let encrypted = cipher.update(text, 'utf8', 'hex');
      encrypted += cipher.final('hex');
      
      const tag = cipher.getAuthTag();
      
      return iv.toString('hex') + ':' + tag.toString('hex') + ':' + encrypted;
    } catch (error) {
      logger.error('Data encryption failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw new CustomError('Encryption failed', 500, 'ENCRYPTION_ERROR');
    }
  }

  /**
   * Decrypt sensitive data
   */
  static decrypt(encryptedData: string, key: string): string {
    try {
      const crypto = require('crypto');
      const parts = encryptedData.split(':');
      
      if (parts.length !== 3) {
        throw new Error('Invalid encrypted data format');
      }
      
      const iv = Buffer.from(parts[0], 'hex');
      const tag = Buffer.from(parts[1], 'hex');
      const encrypted = parts[2];
      
      const keyBuffer = crypto.scryptSync(key, 'salt', DataEncryption.keyLength);
      const decipher = crypto.createDecipher(DataEncryption.algorithm, keyBuffer, iv);
      decipher.setAuthTag(tag);
      
      let decrypted = decipher.update(encrypted, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      
      return decrypted;
    } catch (error) {
      logger.error('Data decryption failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw new CustomError('Decryption failed', 500, 'DECRYPTION_ERROR');
    }
  }

  /**
   * Hash sensitive data (one-way)
   */
  static hash(data: string): string {
    try {
      const crypto = require('crypto');
      return crypto.createHash('sha256').update(data).digest('hex');
    } catch (error) {
      logger.error('Data hashing failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw new CustomError('Hashing failed', 500, 'HASHING_ERROR');
    }
  }
}

/**
 * HTTPS enforcement middleware
 */
export function httpsEnforcementMiddleware(req: Request, res: Response, next: NextFunction): void {
  const correlationId = (req as any).correlationId;

  // Skip in development
  if (process.env.NODE_ENV !== 'production') {
    return next();
  }

  // Check if request is secure
  const isSecure = req.secure || 
                   req.get('X-Forwarded-Proto') === 'https' ||
                   req.get('X-Forwarded-Ssl') === 'on';

  if (!isSecure) {
    logger.security('Insecure HTTP request blocked', {
      ip: req.ip,
      method: req.method,
      path: req.path,
      userAgent: req.get('User-Agent'),
    }, correlationId);

    res.status(426).json({
      success: false,
      error: {
        code: 'HTTPS_REQUIRED',
        message: 'HTTPS is required for this service',
        timestamp: new Date().toISOString(),
        correlationId,
      },
    });
    return;
  }

  next();
}

/**
 * Security audit logging
 */
export function auditLoggingMiddleware(req: Request, res: Response, next: NextFunction): void {
  const correlationId = (req as any).correlationId;
  const startTime = Date.now();

  // Log request start
  logger.audit('Request started', {
    method: req.method,
    path: req.path,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    timestamp: new Date().toISOString(),
  }, correlationId);

  // Log response when finished
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    
    logger.audit('Request completed', {
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      duration,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      timestamp: new Date().toISOString(),
    }, correlationId);
  });

  next();
}