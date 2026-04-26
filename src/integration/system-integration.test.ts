import request from 'supertest';
import { app } from '../server';

// Mock external dependencies
jest.mock('../config/database');
jest.mock('../config/redis');
jest.mock('../services/CacheService');
jest.mock('../services/PerformanceMonitoringService');

describe('System Integration Tests', () => {
  describe('Health Check Integration', () => {
    it('should return comprehensive health status', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body).toHaveProperty('status');
      expect(response.body).toHaveProperty('timestamp');
      expect(response.body).toHaveProperty('uptime');
      expect(response.body).toHaveProperty('services');
      expect(response.body).toHaveProperty('system');
      expect(Array.isArray(response.body.services)).toBe(true);
    });

    it('should return readiness probe status', async () => {
      const response = await request(app)
        .get('/health/ready')
        .expect(200);

      expect(response.body).toHaveProperty('status');
      expect(['ready', 'not_ready']).toContain(response.body.status);
    });

    it('should return liveness probe status', async () => {
      const response = await request(app)
        .get('/health/live')
        .expect(200);

      expect(response.body).toHaveProperty('status');
      expect(['alive', 'not_alive']).toContain(response.body.status);
    });
  });

  describe('Security Integration', () => {
    it('should include security headers in responses', async () => {
      const response = await request(app)
        .get('/info')
        .expect(200);

      expect(response.headers).toHaveProperty('x-frame-options');
      expect(response.headers).toHaveProperty('x-content-type-options');
      expect(response.headers).toHaveProperty('x-xss-protection');
    });

    it('should include correlation ID in responses', async () => {
      const response = await request(app)
        .get('/info')
        .expect(200);

      expect(response.headers).toHaveProperty('x-correlation-id');
      expect(response.body).toHaveProperty('correlationId');
    });
  });

  describe('Error Handling Integration', () => {
    it('should handle 404 errors with proper format', async () => {
      const response = await request(app)
        .get('/nonexistent-endpoint')
        .expect(404);

      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Endpoint not found',
          timestamp: expect.any(String),
          correlationId: expect.any(String),
        },
      });
    });
  });

  describe('System Resilience', () => {
    it('should continue operating with basic endpoints', async () => {
      const response = await request(app)
        .get('/info')
        .expect(200);

      expect(response.body).toHaveProperty('service');
      expect(response.body).toHaveProperty('version');
      expect(response.body).toHaveProperty('environment');
    });
  });
});