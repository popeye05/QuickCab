import { Router, Request, Response } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { RideComparisonService } from '../services/RideComparisonService';
import { BookingAnalyticsService } from '../services/BookingAnalyticsService';
import { DeepLinkValidationService } from '../services/DeepLinkValidationService';
import { FareAggregatorService } from '../services/FareAggregatorService';
import { VehicleType, SortCriteria, RequestStatus } from '../types';
import { logger } from '../utils/logger';

const router = Router();
const rideComparisonService = new RideComparisonService();
const bookingAnalyticsService = new BookingAnalyticsService();
const deepLinkValidationService = new DeepLinkValidationService();
const fareAggregatorService = new FareAggregatorService();

/**
 * POST /api/rides/compare
 * Initiate a new ride comparison request
 * Requirements 6.2, 6.3: Asynchronous request processing
 */
router.post('/compare', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { pickupLocation, destination, vehicleType, preferences } = req.body;
  const userId = (req as any).user?.userId;

  logger.info('Ride comparison request received', {
    userId,
    pickup: pickupLocation,
    destination: destination,
    vehicleType
  });

  // Validate required fields
  if (!pickupLocation || !pickupLocation.latitude || !pickupLocation.longitude) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_PICKUP_LOCATION',
        message: 'Valid pickup location with latitude and longitude is required',
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  if (!destination || !destination.latitude || !destination.longitude) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_DESTINATION',
        message: 'Valid destination with latitude and longitude is required',
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  // Validate vehicle type if provided
  if (vehicleType && !Object.values(VehicleType).includes(vehicleType)) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_VEHICLE_TYPE',
        message: `Invalid vehicle type. Must be one of: ${Object.values(VehicleType).join(', ')}`,
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  // Validate preferences if provided
  if (preferences) {
    if (preferences.defaultSortCriteria && !Object.values(SortCriteria).includes(preferences.defaultSortCriteria)) {
      res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_SORT_CRITERIA',
          message: `Invalid sort criteria. Must be one of: ${Object.values(SortCriteria).join(', ')}`,
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    if (preferences.vehicleTypePreferences) {
      const invalidTypes = preferences.vehicleTypePreferences.filter(
        (type: string) => !Object.values(VehicleType).includes(type as VehicleType)
      );
      if (invalidTypes.length > 0) {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_VEHICLE_TYPE_PREFERENCES',
            message: `Invalid vehicle types in preferences: ${invalidTypes.join(', ')}`,
            timestamp: new Date().toISOString(),
          },
        });
        return;
      }
    }
  }

  try {
    const result = await rideComparisonService.initiateComparison(
      userId,
      pickupLocation,
      destination,
      vehicleType,
      preferences
    );

    logger.info('Ride comparison initiated successfully', {
      userId,
      requestId: result.requestId,
      status: result.status
    });

    res.status(202).json({
      success: true,
      data: {
        requestId: result.requestId,
        status: result.status,
        message: 'Comparison request initiated. Use the status endpoint to check progress.',
        estimatedCompletionTime: '10-15 seconds'
      },
    });

  } catch (error) {
    logger.error('Failed to initiate ride comparison', {
      userId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    res.status(500).json({
      success: false,
      error: {
        code: 'COMPARISON_INITIATION_FAILED',
        message: 'Failed to initiate ride comparison. Please try again.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

/**
 * GET /api/rides/status/:requestId
 * Check the status of a ride comparison request
 * Requirement 6.4: Status endpoint for checking comparison progress
 */
router.get('/status/:requestId', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { requestId } = req.params;
  const userId = (req as any).user?.userId;

  logger.debug('Status check requested', { requestId, userId });

  // Validate request ID format (UUID)
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(requestId)) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_REQUEST_ID',
        message: 'Invalid request ID format',
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  try {
    const comparisonRequest = await rideComparisonService.getComparisonStatus(requestId);

    if (!comparisonRequest) {
      res.status(404).json({
        success: false,
        error: {
          code: 'REQUEST_NOT_FOUND',
          message: 'Comparison request not found or has expired',
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    // Verify user ownership of the request
    if (comparisonRequest.userId !== userId) {
      res.status(403).json({
        success: false,
        error: {
          code: 'ACCESS_DENIED',
          message: 'You do not have permission to access this request',
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    // Get price updates if available
    const priceUpdates = await rideComparisonService.getPriceUpdates(requestId);

    // Prepare response based on status
    const responseData: any = {
      requestId: comparisonRequest.requestId,
      status: comparisonRequest.status,
      createdAt: comparisonRequest.createdAt,
      updatedAt: comparisonRequest.updatedAt,
      pickupLocation: comparisonRequest.pickupLocation,
      destination: comparisonRequest.destination,
      vehicleType: comparisonRequest.vehicleType,
      preferences: comparisonRequest.preferences
    };

    // Add results if completed
    if (comparisonRequest.status === RequestStatus.COMPLETED && comparisonRequest.results) {
      responseData.results = {
        rides: comparisonRequest.results.rides,
        savings: comparisonRequest.results.savings,
        summary: {
          totalProviders: comparisonRequest.results.totalProviders,
          successfulProviders: comparisonRequest.results.successfulProviders,
          failedProviders: comparisonRequest.results.failedProviders,
          ridesFound: comparisonRequest.results.rides.length
        }
      };

      // Add price updates if any
      if (priceUpdates.length > 0) {
        responseData.priceUpdates = priceUpdates;
      }
    }

    // Add error if failed
    if (comparisonRequest.status === RequestStatus.FAILED && comparisonRequest.error) {
      responseData.error = comparisonRequest.error;
    }

    // Add progress information for processing status
    if (comparisonRequest.status === RequestStatus.PROCESSING) {
      responseData.message = 'Comparison in progress. Querying ride providers...';
      responseData.estimatedRemainingTime = '5-10 seconds';
    }

    logger.debug('Status check completed', {
      requestId,
      userId,
      status: comparisonRequest.status,
      hasResults: !!comparisonRequest.results,
      priceUpdates: priceUpdates.length
    });

    res.status(200).json({
      success: true,
      data: responseData,
    });

  } catch (error) {
    logger.error('Failed to get comparison status', {
      requestId,
      userId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    res.status(500).json({
      success: false,
      error: {
        code: 'STATUS_CHECK_FAILED',
        message: 'Failed to retrieve comparison status. Please try again.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

/**
 * POST /api/rides/book
 * Generate deep-link for booking with validation, analytics, and fallback handling
 * Requirements 7.1, 7.2, 7.4, 7.5: Enhanced booking redirection functionality
 */
router.post('/book', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { requestId, provider, vehicleType } = req.body;
  const userId = (req as any).user?.userId;
  const userAgent = req.get('User-Agent');

  logger.info('Enhanced booking request received', { 
    requestId, 
    provider, 
    vehicleType, 
    userId,
    userAgent: userAgent?.substring(0, 100)
  });

  // Validate required fields
  if (!requestId || !provider || !vehicleType) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_REQUIRED_FIELDS',
        message: 'Request ID, provider, and vehicle type are required',
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  try {
    // Get the comparison request to verify ownership and get ride details
    const comparisonRequest = await rideComparisonService.getComparisonStatus(requestId);

    if (!comparisonRequest) {
      res.status(404).json({
        success: false,
        error: {
          code: 'REQUEST_NOT_FOUND',
          message: 'Comparison request not found or has expired',
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    // Verify user ownership
    if (comparisonRequest.userId !== userId) {
      res.status(403).json({
        success: false,
        error: {
          code: 'ACCESS_DENIED',
          message: 'You do not have permission to access this request',
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    // Check if comparison is completed
    if (comparisonRequest.status !== RequestStatus.COMPLETED || !comparisonRequest.results) {
      res.status(400).json({
        success: false,
        error: {
          code: 'COMPARISON_NOT_COMPLETED',
          message: 'Comparison must be completed before booking',
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    // Find the selected ride option
    const selectedRide = comparisonRequest.results.rides.find(
      ride => ride.provider === provider && ride.vehicleType === vehicleType
    );

    if (!selectedRide) {
      res.status(404).json({
        success: false,
        error: {
          code: 'RIDE_OPTION_NOT_FOUND',
          message: 'Selected ride option not found in comparison results',
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    // Validate the deep-link
    const validationResult = await deepLinkValidationService.validateDeepLink(
      selectedRide.deepLink,
      provider,
      vehicleType as VehicleType,
      comparisonRequest.pickupLocation,
      comparisonRequest.destination
    );

    let responseData: any = {
      provider: selectedRide.provider,
      vehicleType: selectedRide.vehicleType,
      estimatedPrice: selectedRide.price,
      currency: selectedRide.currency,
      estimatedArrival: selectedRide.estimatedArrival,
      savings: selectedRide.savings || 0,
    };

    // Track deep-link generation
    await bookingAnalyticsService.trackDeepLinkGeneration(
      userId,
      requestId,
      provider,
      vehicleType,
      selectedRide.deepLink,
      userAgent
    );

    if (validationResult.isValid && !validationResult.fallbackRequired) {
      // Deep-link is valid - provide direct booking
      responseData = {
        ...responseData,
        deepLink: validationResult.sanitizedLink,
        message: 'Redirecting to provider app for booking...',
        instructions: `You will be redirected to the ${provider} app to complete your booking.`,
        bookingMethod: 'deep_link',
        platformSupported: deepLinkValidationService.isPlatformSupported(selectedRide.deepLink, userAgent)
      };

      // Log warnings if any
      if (validationResult.warnings.length > 0) {
        logger.warn('Deep-link validation warnings', {
          requestId,
          provider,
          warnings: validationResult.warnings
        });
      }

    } else {
      // Deep-link validation failed or fallback required
      logger.warn('Deep-link validation failed, providing fallback', {
        requestId,
        provider,
        errors: validationResult.errors,
        fallbackType: validationResult.fallbackType
      });

      // Generate fallback instructions
      const fallbackInstructions = deepLinkValidationService.generateFallbackInstructions(
        provider,
        vehicleType as VehicleType,
        comparisonRequest.pickupLocation,
        comparisonRequest.destination,
        validationResult.fallbackType || 'manual_instructions'
      );

      // Track fallback usage
      await bookingAnalyticsService.trackFallbackInstructions(
        userId,
        requestId,
        provider,
        vehicleType,
        validationResult.fallbackType || 'manual_instructions',
        validationResult.errors.join('; ')
      );

      responseData = {
        ...responseData,
        bookingMethod: 'fallback',
        fallbackType: validationResult.fallbackType,
        fallbackInstructions,
        message: 'Direct booking unavailable. Please follow the manual booking instructions below.',
        validationErrors: validationResult.errors
      };

      // Include web fallback URL if available
      if (validationResult.fallbackType === 'web_redirect' && fallbackInstructions.contactInfo.website) {
        responseData.webFallbackUrl = fallbackInstructions.contactInfo.website;
      }
    }

    // Add analytics tracking ID for follow-up
    responseData.trackingId = `${requestId}-${provider}-${Date.now()}`;

    res.status(200).json({
      success: true,
      data: responseData,
    });

    logger.info('Enhanced booking response generated', {
      requestId,
      provider,
      vehicleType,
      userId,
      bookingMethod: responseData.bookingMethod,
      fallbackType: responseData.fallbackType,
      price: selectedRide.price,
      validationErrors: validationResult.errors.length
    });

  } catch (error) {
    logger.error('Enhanced booking failed', {
      requestId,
      provider,
      vehicleType,
      userId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    // Track booking failure
    if (userId) {
      try {
        await bookingAnalyticsService.trackEvent({
          eventType: 'booking_failed' as any,
          userId,
          requestId: requestId || 'unknown',
          provider: provider || 'unknown',
          vehicleType: vehicleType || 'unknown',
          metadata: {
            errorReason: error instanceof Error ? error.message : 'Unknown error'
          }
        });
      } catch (analyticsError) {
        logger.error('Failed to track booking failure', { analyticsError });
      }
    }

    res.status(500).json({
      success: false,
      error: {
        code: 'BOOKING_FAILED',
        message: 'Failed to generate booking information. Please try again.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

/**
 * POST /api/rides/track-click
 * Track deep-link click events for analytics
 * Requirements 7.4: Track successful booking redirections for analytics
 */
router.post('/track-click', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { requestId, provider, vehicleType, trackingId } = req.body;
  const userId = (req as any).user?.userId;
  const userAgent = req.get('User-Agent');

  logger.debug('Deep-link click tracking request', { 
    requestId, 
    provider, 
    vehicleType, 
    trackingId,
    userId 
  });

  // Validate required fields
  if (!requestId || !provider || !vehicleType) {
    res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_REQUIRED_FIELDS',
        message: 'Request ID, provider, and vehicle type are required for tracking',
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  try {
    // Track the deep-link click
    const eventId = await bookingAnalyticsService.trackDeepLinkClick(
      userId,
      requestId,
      provider,
      vehicleType,
      userAgent
    );

    res.status(200).json({
      success: true,
      data: {
        eventId,
        message: 'Click event tracked successfully'
      },
    });

    logger.info('Deep-link click tracked', {
      eventId,
      requestId,
      provider,
      vehicleType,
      userId
    });

  } catch (error) {
    logger.error('Failed to track deep-link click', {
      requestId,
      provider,
      vehicleType,
      userId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    // Don't fail the request for tracking errors
    res.status(200).json({
      success: true,
      data: {
        message: 'Tracking failed but request processed'
      },
    });
  }
}));

/**
 * GET /api/rides/analytics/:requestId
 * Get booking analytics for a specific request
 * Requirements 7.4: Analytics and tracking functionality
 */
router.get('/analytics/:requestId', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { requestId } = req.params;
  const userId = (req as any).user?.userId;

  logger.debug('Analytics request', { requestId, userId });

  // Validate request ID format
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(requestId)) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_REQUEST_ID',
        message: 'Invalid request ID format',
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  try {
    // Verify user has access to this request
    const comparisonRequest = await rideComparisonService.getComparisonStatus(requestId);
    
    if (!comparisonRequest) {
      res.status(404).json({
        success: false,
        error: {
          code: 'REQUEST_NOT_FOUND',
          message: 'Request not found or has expired',
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    if (comparisonRequest.userId !== userId) {
      res.status(403).json({
        success: false,
        error: {
          code: 'ACCESS_DENIED',
          message: 'You do not have permission to access this request analytics',
          timestamp: new Date().toISOString(),
        },
      });
      return;
    }

    // Get booking events for this request
    const events = await bookingAnalyticsService.getRequestEvents(requestId);

    res.status(200).json({
      success: true,
      data: {
        requestId,
        events,
        summary: {
          totalEvents: events.length,
          eventTypes: [...new Set(events.map(e => e.eventType))],
          lastEventTime: events.length > 0 ? events[events.length - 1].timestamp : null
        }
      },
    });

    logger.debug('Analytics retrieved', {
      requestId,
      userId,
      eventCount: events.length
    });

  } catch (error) {
    logger.error('Failed to get analytics', {
      requestId,
      userId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    res.status(500).json({
      success: false,
      error: {
        code: 'ANALYTICS_FAILED',
        message: 'Failed to retrieve analytics. Please try again.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

/**
 * GET /api/rides/cache/stats
 * Get cache statistics and performance metrics
 * Requirements 8.2, 8.4, 8.5: Performance monitoring and metrics
 */
router.get('/cache/stats', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const userId = (req as any).user?.userId;

  logger.debug('Cache stats request', { userId });

  try {
    // Get cache statistics
    const cacheStats = await fareAggregatorService.getCacheStats();
    
    // Get performance metrics
    const performanceMetrics = await fareAggregatorService.getPerformanceMetrics();
    
    // Get provider performance
    // const providerPerformance = await fareAggregatorService
    //   .getPerformanceMonitoringService()
    //   .getProviderPerformance();
    const providerPerformance: any[] = []; // Temporarily disabled
    
    // Get route performance (top 10)
    // const routePerformance = await fareAggregatorService
    //   .getPerformanceMonitoringService()
    //   .getRoutePerformance();
    const routePerformance: any[] = []; // Temporarily disabled

    res.status(200).json({
      success: true,
      data: {
        cache: cacheStats,
        performance: performanceMetrics,
        providers: providerPerformance.slice(0, 10),
        routes: routePerformance.slice(0, 10),
        timestamp: new Date().toISOString()
      },
    });

    logger.debug('Cache stats retrieved', { userId });

  } catch (error) {
    logger.error('Failed to get cache stats', {
      userId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    res.status(500).json({
      success: false,
      error: {
        code: 'CACHE_STATS_FAILED',
        message: 'Failed to retrieve cache statistics. Please try again.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

/**
 * POST /api/rides/cache/warm
 * Warm cache for popular routes
 * Requirements 8.4: Cache warming for popular routes
 */
router.post('/cache/warm', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const userId = (req as any).user?.userId;

  logger.info('Cache warming request', { userId });

  try {
    // Start cache warming (async operation)
    await fareAggregatorService.warmCache();

    res.status(200).json({
      success: true,
      data: {
        message: 'Cache warming initiated for popular routes',
        timestamp: new Date().toISOString()
      },
    });

    logger.info('Cache warming initiated', { userId });

  } catch (error) {
    logger.error('Failed to warm cache', {
      userId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    res.status(500).json({
      success: false,
      error: {
        code: 'CACHE_WARMING_FAILED',
        message: 'Failed to initiate cache warming. Please try again.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

/**
 * POST /api/rides/cache/invalidate
 * Invalidate cache with specified strategy
 * Requirements 8.4: Cache invalidation strategies
 */
router.post('/cache/invalidate', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { strategy = 'time' } = req.body;
  const userId = (req as any).user?.userId;

  logger.info('Cache invalidation request', { userId, strategy });

  // Validate strategy
  const validStrategies = ['time', 'event', 'popularity', 'all'];
  if (!validStrategies.includes(strategy)) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_STRATEGY',
        message: `Invalid invalidation strategy. Must be one of: ${validStrategies.join(', ')}`,
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  try {
    // Invalidate cache with specified strategy
    const deletedCount = await fareAggregatorService.invalidateCache(strategy);

    res.status(200).json({
      success: true,
      data: {
        strategy,
        deletedEntries: deletedCount,
        message: `Cache invalidation completed using ${strategy} strategy`,
        timestamp: new Date().toISOString()
      },
    });

    logger.info('Cache invalidation completed', { 
      userId, 
      strategy, 
      deletedCount 
    });

  } catch (error) {
    logger.error('Failed to invalidate cache', {
      userId,
      strategy,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    res.status(500).json({
      success: false,
      error: {
        code: 'CACHE_INVALIDATION_FAILED',
        message: 'Failed to invalidate cache. Please try again.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

/**
 * GET /api/rides/performance/alerts
 * Get recent performance alerts
 * Requirements 8.5: Performance monitoring and metrics
 */
router.get('/performance/alerts', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { limit = 50 } = req.query;
  const userId = (req as any).user?.userId;

  logger.debug('Performance alerts request', { userId, limit });

  try {
    // Get recent alerts
    // const alerts = await fareAggregatorService
    //   .getPerformanceMonitoringService()
    //   .getRecentAlerts(Number(limit));
    const alerts: any[] = []; // Temporarily disabled

    res.status(200).json({
      success: true,
      data: {
        alerts,
        count: alerts.length,
        timestamp: new Date().toISOString()
      },
    });

    logger.debug('Performance alerts retrieved', { 
      userId, 
      alertCount: alerts.length 
    });

  } catch (error) {
    logger.error('Failed to get performance alerts', {
      userId,
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    res.status(500).json({
      success: false,
      error: {
        code: 'ALERTS_FAILED',
        message: 'Failed to retrieve performance alerts. Please try again.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

/**
 * GET /api/rides/health
 * Health check for all ride services including cache and performance monitoring
 * Requirements 8.1, 9.1: System resilience and health monitoring
 */
router.get('/health', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  logger.debug('Health check request');

  try {
    // Get comprehensive health status
    const healthStatus = await fareAggregatorService.healthCheck();
    
    // Determine overall health
    const allProvidersHealthy = Object.values(healthStatus.providers).every(status => status);
    const overallHealth = allProvidersHealthy && 
                         healthStatus.cache;
                         // && healthStatus.performanceMonitoring; // Temporarily disabled

    const responseStatus = overallHealth ? 200 : 503;

    res.status(responseStatus).json({
      success: overallHealth,
      data: {
        status: overallHealth ? 'healthy' : 'degraded',
        services: {
          providers: healthStatus.providers,
          cache: healthStatus.cache,
          // performanceMonitoring: healthStatus.performanceMonitoring // Temporarily disabled
        },
        summary: {
          totalProviders: Object.keys(healthStatus.providers).length,
          healthyProviders: Object.values(healthStatus.providers).filter(Boolean).length,
          cacheHealthy: healthStatus.cache,
          // monitoringHealthy: healthStatus.performanceMonitoring // Temporarily disabled
        },
        timestamp: new Date().toISOString()
      },
    });

    logger.debug('Health check completed', { 
      overallHealth,
      providers: healthStatus.providers,
      cache: healthStatus.cache,
      // monitoring: healthStatus.performanceMonitoring // Temporarily disabled
    });

  } catch (error) {
    logger.error('Health check failed', {
      error: error instanceof Error ? error.message : 'Unknown error'
    });

    res.status(503).json({
      success: false,
      error: {
        code: 'HEALTH_CHECK_FAILED',
        message: 'Health check failed. System may be experiencing issues.',
        timestamp: new Date().toISOString(),
      },
    });
  }
}));

export default router;