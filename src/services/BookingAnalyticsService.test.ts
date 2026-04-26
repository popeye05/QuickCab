import { BookingAnalyticsService, BookingEventType } from './BookingAnalyticsService';
import { VehicleType } from '../types';

// Mock Redis client
const mockRedisClient = {
  setEx: jest.fn(),
  get: jest.fn(),
  keys: jest.fn(),
  ping: jest.fn()
};

jest.mock('../config/redis', () => ({
  getRedisClient: () => mockRedisClient
}));

jest.mock('../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  }
}));

describe('BookingAnalyticsService', () => {
  let service: BookingAnalyticsService;

  beforeEach(() => {
    service = new BookingAnalyticsService();
    jest.clearAllMocks();
  });

  describe('trackEvent', () => {
    it('should track a booking event successfully', async () => {
      mockRedisClient.setEx.mockResolvedValue('OK');
      mockRedisClient.get.mockResolvedValue(null);

      const eventData = {
        eventType: BookingEventType.DEEP_LINK_GENERATED,
        userId: 'user123',
        requestId: 'req123',
        provider: 'uber',
        vehicleType: VehicleType.ECONOMY
      };

      const eventId = await service.trackEvent(eventData);

      expect(eventId).toContain('req123-deep_link_generated');
      expect(mockRedisClient.setEx).toHaveBeenCalledTimes(3); // Event + 2 analytics (global + provider)
    });

    it('should handle tracking errors gracefully', async () => {
      mockRedisClient.setEx.mockRejectedValue(new Error('Redis error'));

      const eventData = {
        eventType: BookingEventType.DEEP_LINK_GENERATED,
        userId: 'user123',
        requestId: 'req123',
        provider: 'uber',
        vehicleType: VehicleType.ECONOMY
      };

      await expect(service.trackEvent(eventData)).rejects.toThrow('Redis error');
    });
  });

  describe('trackDeepLinkGeneration', () => {
    it('should track deep-link generation with metadata', async () => {
      mockRedisClient.setEx.mockResolvedValue('OK');
      mockRedisClient.get.mockResolvedValue(null);

      const eventId = await service.trackDeepLinkGeneration(
        'user123',
        'req123',
        'uber',
        VehicleType.ECONOMY,
        'uber://ride?pickup=123',
        'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X)'
      );

      expect(eventId).toContain('req123-deep_link_generated');
      expect(mockRedisClient.setEx).toHaveBeenCalled();
    });
  });

  describe('trackFallbackInstructions', () => {
    it('should track fallback instructions usage', async () => {
      mockRedisClient.setEx.mockResolvedValue('OK');
      mockRedisClient.get.mockResolvedValue(null);

      const eventId = await service.trackFallbackInstructions(
        'user123',
        'req123',
        'uber',
        VehicleType.ECONOMY,
        'app_store',
        'Deep-link validation failed'
      );

      expect(eventId).toContain('req123-fallback_instructions_shown');
      expect(mockRedisClient.setEx).toHaveBeenCalled();
    });
  });

  describe('getAnalytics', () => {
    it('should return analytics data when available', async () => {
      const mockAnalytics = {
        totalBookingAttempts: 10,
        successfulBookings: 8,
        failedBookings: 2,
        deepLinkSuccessRate: 0.8,
        fallbackUsageRate: 0.2,
        providerBreakdown: { uber: 5, ola: 3, rapido: 2 },
        vehicleTypeBreakdown: { economy: 7, premium: 3 }
      };

      mockRedisClient.get.mockResolvedValue(JSON.stringify(mockAnalytics));

      const analytics = await service.getAnalytics();

      expect(analytics).toEqual(mockAnalytics);
    });

    it('should return empty analytics when no data available', async () => {
      mockRedisClient.get.mockResolvedValue(null);

      const analytics = await service.getAnalytics();

      expect(analytics.totalBookingAttempts).toBe(0);
      expect(analytics.successfulBookings).toBe(0);
      expect(analytics.failedBookings).toBe(0);
    });
  });

  describe('getRequestEvents', () => {
    it('should return events for a specific request', async () => {
      const mockEvents = [
        {
          eventId: 'req123-deep_link_generated-1234567890',
          eventType: BookingEventType.DEEP_LINK_GENERATED,
          userId: 'user123',
          requestId: 'req123',
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          timestamp: new Date().toISOString()
        }
      ];

      mockRedisClient.keys.mockResolvedValue(['booking_event:req123-deep_link_generated-1234567890']);
      mockRedisClient.get.mockResolvedValue(JSON.stringify(mockEvents[0]));

      const events = await service.getRequestEvents('req123');

      expect(events).toHaveLength(1);
      expect(events[0].eventType).toBe(BookingEventType.DEEP_LINK_GENERATED);
    });

    it('should handle errors when getting request events', async () => {
      mockRedisClient.keys.mockRejectedValue(new Error('Redis error'));

      const events = await service.getRequestEvents('req123');

      expect(events).toEqual([]);
    });
  });

  describe('healthCheck', () => {
    it('should return healthy status when Redis is available', async () => {
      mockRedisClient.ping.mockResolvedValue('PONG');

      const health = await service.healthCheck();

      expect(health.status).toBe('healthy');
      expect(health.redis).toBe(true);
    });

    it('should return unhealthy status when Redis is unavailable', async () => {
      mockRedisClient.ping.mockRejectedValue(new Error('Redis down'));

      const health = await service.healthCheck();

      expect(health.status).toBe('unhealthy');
      expect(health.redis).toBe(false);
    });
  });
});