import express from 'express';
import cors from 'cors';
import { config } from './config/config';
import { connectDatabase } from './config/database';
import { connectRedis } from './config/redis';
import { logger } from './utils/logger';
import { 
  errorHandler, 
  correlationIdMiddleware, 
  requestTimingMiddleware,
  setupUnhandledRejectionHandler,
  setupUncaughtExceptionHandler
} from './middleware/errorHandler';
import { authMiddleware } from './middleware/auth';
import {
  securityHeadersMiddleware,
  inputSanitizationMiddleware,
  requestValidationMiddleware,
  createRateLimiters,
  ipFilterMiddleware,
  securityLoggingMiddleware,
  httpsEnforcementMiddleware,
  auditLoggingMiddleware,
} from './middleware/securityMiddleware';

// Import route handlers - will be loaded after connections are established
// import authRoutes from './routes/auth';
// import userRoutes from './routes/users';
// import locationRoutes from './routes/locations';
// import rideRoutes from './routes/rides';
// import { adminRouter } from './routes/admin';

// Import optimization services
import { getConnectionPoolService } from './services/ConnectionPoolService';
import { getQueryMonitoringService } from './services/QueryMonitoringService';
import { getHealthCheckService } from './services/HealthCheckService';
import { getGracefulShutdownService } from './services/GracefulShutdownService';

const app = express();

// Setup global error handlers
setupUnhandledRejectionHandler();
setupUncaughtExceptionHandler();

// Initialize graceful shutdown service
const gracefulShutdownService = getGracefulShutdownService({
  gracefulTimeoutMs: 30000,
  forceExitTimeoutMs: 35000,
  enableHealthCheckDuringShutdown: true,
});

// Create rate limiters
const rateLimiters = createRateLimiters();

// HTTPS enforcement (production only)
app.use(httpsEnforcementMiddleware);

// Security headers middleware
app.use(securityHeadersMiddleware);

// IP filtering middleware
app.use(ipFilterMiddleware);

// CORS configuration
app.use(cors({
  origin: config.cors.origin,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-correlation-id'],
}));

// Rate limiting with enhanced error handling (legacy - kept for reference)
// const limiter = rateLimit({
//   windowMs: config.rateLimit.windowMs,
//   max: config.rateLimit.maxRequests,
//   message: {
//     success: false,
//     error: {
//       code: 'RATE_LIMIT_EXCEEDED',
//       message: 'Too many requests from this IP, please try again later.',
//       timestamp: new Date().toISOString(),
//     },
//   },
//   standardHeaders: true,
//   legacyHeaders: false,
//   handler: (req: Request, res: Response) => {
//     const correlationId = (req as any).correlationId;
//     logger.security('Rate limit exceeded', {
//       ip: req.ip,
//       userAgent: req.get('User-Agent'),
//       path: (req as any).path,
//       method: req.method,
//     }, correlationId);
    
//     res.status(429).json({
//       success: false,
//       error: {
//         code: 'RATE_LIMIT_EXCEEDED',
//         message: 'Too many requests from this IP, please try again later.',
//         timestamp: new Date().toISOString(),
//         correlationId,
//       },
//     });
//   },
// });

// Correlation ID middleware (must be first)
app.use(correlationIdMiddleware);

// Security logging and audit middleware
app.use(securityLoggingMiddleware);
app.use(auditLoggingMiddleware);

// Request timing middleware
app.use(requestTimingMiddleware);

// Input validation and sanitization
app.use(requestValidationMiddleware);
app.use(inputSanitizationMiddleware);

// Rate limiting (general)
app.use(rateLimiters.general);

// Body parsing middleware with error handling
app.use(express.json({ 
  limit: '10mb',
  verify: (req, res, buf) => {
    try {
      JSON.parse(buf.toString());
    } catch (error) {
      const correlationId = (req as any).correlationId;
      logger.warn('Invalid JSON in request body', {
        error: error instanceof Error ? error.message : 'Unknown error',
        path: (req as any).path,
        method: req.method,
      }, correlationId);
      throw new Error('Invalid JSON in request body');
    }
  }
}));

app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging with correlation ID
app.use((req, res, next) => {
  const correlationId = (req as any).correlationId;
  
  logger.info('Request received', {
    method: req.method,
    path: req.path,
    query: req.query,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    contentLength: req.get('content-length'),
  }, correlationId);
  
  next();
});

// Shutdown status middleware
app.use((req, res, next) => {
  if (gracefulShutdownService.isShutdownInProgress()) {
    const correlationId = (req as any).correlationId;
    
    logger.warn('Request received during shutdown', {
      method: req.method,
      path: req.path,
    }, correlationId);
    
    res.status(503).json({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Service is shutting down, please try again later',
        timestamp: new Date().toISOString(),
        correlationId,
      },
    });
    return;
  }
  
  next();
});

// Enhanced health check endpoints
app.get('/health', async (req, res) => {
  const correlationId = (req as any).correlationId;
  
  try {
    const healthCheckService = getHealthCheckService();
    const health = await healthCheckService.performHealthCheck(correlationId);
    
    const statusCode = health.status === 'healthy' ? 200 : 
                      health.status === 'degraded' ? 200 : 503;
    
    res.status(statusCode).json(health);
  } catch (error) {
    logger.error('Health check endpoint failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    }, correlationId);
    
    res.status(503).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      error: 'Health check failed',
      correlationId,
    });
  }
});

// Kubernetes readiness probe
app.get('/health/ready', async (req, res) => {
  const correlationId = (req as any).correlationId;
  
  try {
    const healthCheckService = getHealthCheckService();
    const isReady = await healthCheckService.getReadinessProbe();
    
    if (isReady) {
      res.status(200).json({ status: 'ready', correlationId });
    } else {
      res.status(503).json({ status: 'not_ready', correlationId });
    }
  } catch (error) {
    logger.error('Readiness probe failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    }, correlationId);
    
    res.status(503).json({ status: 'not_ready', correlationId });
  }
});

// Kubernetes liveness probe
app.get('/health/live', async (req, res) => {
  const correlationId = (req as any).correlationId;
  
  try {
    const healthCheckService = getHealthCheckService();
    const isLive = await healthCheckService.getLivenessProbe();
    
    if (isLive) {
      res.status(200).json({ status: 'alive', correlationId });
    } else {
      res.status(503).json({ status: 'not_alive', correlationId });
    }
  } catch (error) {
    logger.error('Liveness probe failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    }, correlationId);
    
    res.status(503).json({ status: 'not_alive', correlationId });
  }
});

// Basic info endpoint
app.get('/info', (req, res) => {
  const correlationId = (req as any).correlationId;
  
  res.status(200).json({
    service: 'quickcab-backend',
    version: process.env.npm_package_version || '1.0.0',
    environment: config.nodeEnv,
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    correlationId,
  });
});

// API routes with specific rate limiting - will be loaded after connections
// app.use('/api/auth', rateLimiters.auth, authRoutes);
// app.use('/api/users', authMiddleware, userRoutes);
// app.use('/api/locations', locationRoutes);
// app.use('/api/rides', authMiddleware, rideRoutes);
// app.use('/api/admin', rateLimiters.sensitive, adminRouter);

// 404 handler and error handler will be registered after routes in startServer()

async function startServer() {
  try {
    logger.info('Starting QuickCab server initialization');

    // Connect to databases
    await connectDatabase();
    logger.info('Database connection established');
    
    await connectRedis();
    logger.info('Redis connection established');

    // Now import and register routes after connections are established
    const authRoutes = (await import('./routes/auth')).default;
    const userRoutes = (await import('./routes/users')).default;
    const locationRoutes = (await import('./routes/locations')).default;
    const rideRoutes = (await import('./routes/rides')).default;
    const { adminRouter } = await import('./routes/admin');

    // API routes with specific rate limiting
    app.use('/api/auth', rateLimiters.auth, authRoutes);
    app.use('/api/users', authMiddleware, userRoutes);
    app.use('/api/locations', locationRoutes); // Public endpoint - no auth required
    app.use('/api/rides', authMiddleware, rideRoutes);
    app.use('/api/admin', rateLimiters.sensitive, adminRouter);

    // 404 handler with correlation ID (must be after all routes)
    app.use('*', (req, res) => {
      const correlationId = (req as any).correlationId;
      
      logger.warn('Endpoint not found', {
        method: req.method,
        path: req.path,
        ip: req.ip,
      }, correlationId);
      
      res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Endpoint not found',
          timestamp: new Date().toISOString(),
          correlationId,
        },
      });
    });

    // Global error handler (must be last)
    app.use(errorHandler);

    // Initialize monitoring services
    const connectionPoolService = getConnectionPoolService();
    const queryMonitoringService = getQueryMonitoringService();
    const healthCheckService = getHealthCheckService();
    
    // Start monitoring in production
    if (config.nodeEnv === 'production') {
      connectionPoolService.startMonitoring(60000); // Monitor every minute
      queryMonitoringService.startMonitoring(1000); // 1 second slow query threshold
      healthCheckService.startPeriodicHealthChecks(30000); // Every 30 seconds
      logger.info('Database and health monitoring services started');
    }

    // Setup graceful shutdown
    gracefulShutdownService.setupSignalHandlers();
    
    // Add custom shutdown handlers
    gracefulShutdownService.addShutdownHandler(async () => {
      logger.info('Stopping monitoring services');
      connectionPoolService.stopMonitoring();
      queryMonitoringService.stopMonitoring();
      healthCheckService.stopPeriodicHealthChecks();
    });

    const port = config.port;
    const server = app.listen(port, () => {
      logger.info('QuickCab server started successfully', {
        environment: config.nodeEnv,
        port,
        pid: process.pid,
        nodeVersion: process.version,
        platform: process.platform,
      });
    });

    // Register server with graceful shutdown service
    gracefulShutdownService.registerServer(server);

    // Log startup completion
    logger.audit('Server startup completed', {
      port,
      environment: config.nodeEnv,
      services: ['database', 'redis', 'monitoring', 'health-check'],
    });

  } catch (error) {
    logger.error('Failed to start server', { 
      error: error instanceof Error ? error.message : 'Unknown error',
      stack: error instanceof Error ? error.stack : undefined,
    });
    
    // Attempt graceful shutdown even on startup failure
    process.exit(1);
  }
}

// Start the server
if (require.main === module) {
  startServer();
}

export { app };