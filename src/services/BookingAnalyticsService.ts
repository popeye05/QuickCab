import { getRedisClient } from '../config/redis';
import { logger } from '../utils/logger';
import { RedisClientType } from 'redis';

/**
 * Booking event types for analytics tracking
 */
export enum BookingEventType {
  DEEP_LINK_GENERATED = 'deep_link_generated',
  DEEP_LINK_CLICKED = 'deep_link_clicked',
  BOOKING_INITIATED = 'booking_initiated',
  BOOKING_COMPLETED = 'booking_completed',
  BOOKING_FAILED = 'booking_failed',
  FALLBACK_INSTRUCTIONS_SHOWN = 'fallback_instructions_shown'
}

/**
 * Booking analytics event data
 */
export interface BookingEvent {
  eventId: string;
  eventType: BookingEventType;
  userId: string;
  requestId: string;
  provider: string;
  vehicleType: string;
  timestamp: Date;
  metadata?: {
    deepLink?: string;
    errorReason?: string;
    fallbackType?: string;
    userAgent?: string;
    platform?: string;
  };
}

/**
 * Booking analytics aggregated data
 */
export interface BookingAnalytics {
  totalBookingAttempts: number;
  successfulBookings: number;
  failedBookings: number;
  deepLinkSuccessRate: number;
  fallbackUsageRate: number;
  providerBreakdown: { [provider: string]: number };
  vehicleTypeBreakdown: { [vehicleType: string]: number };
}

/**
 * Service for tracking booking analytics and redirection events
 * Requirements 7.4: Track successful booking redirections for analytics
 */
export class BookingAnalyticsService {
  private redisClient: RedisClientType;
  private readonly ANALYTICS_TTL = 86400 * 30; // 30 days in seconds
  private readonly EVENT_TTL = 86400 * 7; // 7 days for individual events

  constructor() {
    this.redisClient = getRedisClient();
    logger.info('BookingAnalyticsService initialized');
  }

  /**
   * Track a booking event
   */
  async trackEvent(event: Omit<BookingEvent, 'eventId' | 'timestamp'>): Promise<string> {
    try {
      const eventId = `${event.requestId}-${event.eventType}-${Date.now()}`;
      const bookingEvent: BookingEvent = {
        ...event,
        eventId,
        timestamp: new Date()
      };

      // Store individual event
      const eventKey = `booking_event:${eventId}`;
      await this.redisClient.setEx(eventKey, this.EVENT_TTL, JSON.stringify(bookingEvent));

      // Update aggregated analytics
      await this.updateAnalytics(bookingEvent);

      logger.info('Booking event tracked', {
        eventId,
        eventType: event.eventType,
        provider: event.provider,
        userId: event.userId
      });

      return eventId;

    } catch (error) {
      logger.error('Failed to track booking event', {
        eventType: event.eventType,
        provider: event.provider,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      throw error;
    }
  }

  /**
   * Get booking analytics for a specific time period
   */
  async getAnalytics(
    startDate?: Date,
    endDate?: Date,
    provider?: string
  ): Promise<BookingAnalytics> {
    try {
      const analyticsKey = this.getAnalyticsKey(provider);
      const analyticsData = await this.redisClient.get(analyticsKey);

      if (!analyticsData) {
        return this.getEmptyAnalytics();
      }

      const analytics = JSON.parse(analyticsData) as BookingAnalytics;
      
      // If date filtering is needed, we'd need to query individual events
      // For now, return aggregated data
      return analytics;

    } catch (error) {
      logger.error('Failed to get booking analytics', {
        provider,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      return this.getEmptyAnalytics();
    }
  }

  /**
   * Get booking events for a specific request
   */
  async getRequestEvents(requestId: string): Promise<BookingEvent[]> {
    try {
      // In a real implementation, we'd use a more efficient indexing strategy
      // For now, we'll use a simple pattern match
      const pattern = `booking_event:${requestId}-*`;
      const keys = await this.redisClient.keys(pattern);
      
      const events: BookingEvent[] = [];
      for (const key of keys) {
        const eventData = await this.redisClient.get(key);
        if (eventData) {
          const event = JSON.parse(eventData) as BookingEvent;
          event.timestamp = new Date(event.timestamp);
          events.push(event);
        }
      }

      // Sort by timestamp
      events.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

      return events;

    } catch (error) {
      logger.error('Failed to get request events', {
        requestId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      return [];
    }
  }

  /**
   * Track deep-link generation
   */
  async trackDeepLinkGeneration(
    userId: string,
    requestId: string,
    provider: string,
    vehicleType: string,
    deepLink: string,
    userAgent?: string
  ): Promise<string> {
    return await this.trackEvent({
      eventType: BookingEventType.DEEP_LINK_GENERATED,
      userId,
      requestId,
      provider,
      vehicleType,
      metadata: {
        deepLink: this.sanitizeDeepLink(deepLink),
        userAgent,
        platform: this.detectPlatform(userAgent)
      }
    });
  }

  /**
   * Track deep-link click/redirection
   */
  async trackDeepLinkClick(
    userId: string,
    requestId: string,
    provider: string,
    vehicleType: string,
    userAgent?: string
  ): Promise<string> {
    return await this.trackEvent({
      eventType: BookingEventType.DEEP_LINK_CLICKED,
      userId,
      requestId,
      provider,
      vehicleType,
      metadata: {
        userAgent,
        platform: this.detectPlatform(userAgent)
      }
    });
  }

  /**
   * Track fallback instructions shown
   */
  async trackFallbackInstructions(
    userId: string,
    requestId: string,
    provider: string,
    vehicleType: string,
    fallbackType: string,
    errorReason?: string
  ): Promise<string> {
    return await this.trackEvent({
      eventType: BookingEventType.FALLBACK_INSTRUCTIONS_SHOWN,
      userId,
      requestId,
      provider,
      vehicleType,
      metadata: {
        fallbackType,
        errorReason
      }
    });
  }

  /**
   * Update aggregated analytics
   */
  private async updateAnalytics(event: BookingEvent): Promise<void> {
    try {
      const analyticsKey = this.getAnalyticsKey();
      const providerAnalyticsKey = this.getAnalyticsKey(event.provider);

      // Update global analytics
      await this.incrementAnalytics(analyticsKey, event);
      
      // Update provider-specific analytics
      await this.incrementAnalytics(providerAnalyticsKey, event);

    } catch (error) {
      logger.error('Failed to update analytics', {
        eventType: event.eventType,
        provider: event.provider,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  /**
   * Increment analytics counters
   */
  private async incrementAnalytics(analyticsKey: string, event: BookingEvent): Promise<void> {
    const analyticsData = await this.redisClient.get(analyticsKey);
    let analytics: BookingAnalytics;

    if (analyticsData) {
      analytics = JSON.parse(analyticsData);
    } else {
      analytics = this.getEmptyAnalytics();
    }

    // Update counters based on event type
    switch (event.eventType) {
      case BookingEventType.DEEP_LINK_GENERATED:
      case BookingEventType.BOOKING_INITIATED:
        analytics.totalBookingAttempts++;
        break;
      case BookingEventType.BOOKING_COMPLETED:
        analytics.successfulBookings++;
        break;
      case BookingEventType.BOOKING_FAILED:
        analytics.failedBookings++;
        break;
    }

    // Update provider breakdown
    if (!analytics.providerBreakdown[event.provider]) {
      analytics.providerBreakdown[event.provider] = 0;
    }
    analytics.providerBreakdown[event.provider]++;

    // Update vehicle type breakdown
    if (!analytics.vehicleTypeBreakdown[event.vehicleType]) {
      analytics.vehicleTypeBreakdown[event.vehicleType] = 0;
    }
    analytics.vehicleTypeBreakdown[event.vehicleType]++;

    // Calculate rates
    if (analytics.totalBookingAttempts > 0) {
      analytics.deepLinkSuccessRate = analytics.successfulBookings / analytics.totalBookingAttempts;
      analytics.fallbackUsageRate = analytics.failedBookings / analytics.totalBookingAttempts;
    }

    // Store updated analytics
    await this.redisClient.setEx(analyticsKey, this.ANALYTICS_TTL, JSON.stringify(analytics));
  }

  /**
   * Get analytics key for Redis storage
   */
  private getAnalyticsKey(provider?: string): string {
    const date = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    return provider 
      ? `booking_analytics:${provider}:${date}`
      : `booking_analytics:global:${date}`;
  }

  /**
   * Get empty analytics structure
   */
  private getEmptyAnalytics(): BookingAnalytics {
    return {
      totalBookingAttempts: 0,
      successfulBookings: 0,
      failedBookings: 0,
      deepLinkSuccessRate: 0,
      fallbackUsageRate: 0,
      providerBreakdown: {},
      vehicleTypeBreakdown: {}
    };
  }

  /**
   * Sanitize deep-link for logging (remove sensitive parameters)
   */
  private sanitizeDeepLink(deepLink: string): string {
    try {
      const url = new URL(deepLink);
      // Remove potentially sensitive parameters
      url.searchParams.delete('api_key');
      url.searchParams.delete('token');
      url.searchParams.delete('auth');
      return url.toString();
    } catch {
      // If URL parsing fails, return truncated version
      return deepLink.substring(0, 100) + '...';
    }
  }

  /**
   * Detect platform from user agent
   */
  private detectPlatform(userAgent?: string): string {
    if (!userAgent) return 'unknown';
    
    const ua = userAgent.toLowerCase();
    
    if (ua.includes('iphone') || ua.includes('ipad')) {
      return 'ios';
    } else if (ua.includes('android')) {
      return 'android';
    } else if (ua.includes('mobile')) {
      return 'mobile_web';
    } else {
      return 'desktop_web';
    }
  }

  /**
   * Health check for the service
   */
  async healthCheck(): Promise<{ status: string; redis: boolean }> {
    try {
      await this.redisClient.ping();
      return { status: 'healthy', redis: true };
    } catch (error) {
      logger.error('BookingAnalyticsService health check failed', { error });
      return { status: 'unhealthy', redis: false };
    }
  }
}