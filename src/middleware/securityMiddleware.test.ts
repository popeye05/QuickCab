import { Request, Response, NextFunction } from 'express';
import {
  inputSanitizationMiddleware,
  requestValidationMiddleware,
  ipFilterMiddleware,
  securityLoggingMiddleware,
  DataEncryption,
} from './securityMiddleware';

// Mock logger
jest.mock('../utils/logger', () => ({
  logger: {
    security: jest.fn(),
    error: jest.fn(),
    audit: jest.fn(),
  },
}));

describe('Security Middleware', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    mockReq = {
      body: {},
      query: {},
      params: {},
      path: '/test',
      method: 'GET',
      ip: '127.0.0.1',
      get: jest.fn(),
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    mockNext = jest.fn();
    (mockReq as any).correlationId = 'test-correlation-id';
  });

  describe('inputSanitizationMiddleware', () => {
    it('should sanitize XSS attempts in request body', () => {
      mockReq.body = {
        name: '<script>alert("xss")</script>John',
        email: 'test@example.com',
      };

      inputSanitizationMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockReq.body.name).toBe('John');
      expect(mockReq.body.email).toBe('test@example.com');
      expect(mockNext).toHaveBeenCalled();
    });

    it('should sanitize nested objects', () => {
      mockReq.body = {
        user: {
          profile: {
            bio: '<script>alert("xss")</script>Clean bio',
          },
        },
      };

      inputSanitizationMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockReq.body.user.profile.bio).toBe('Clean bio');
      expect(mockNext).toHaveBeenCalled();
    });

    it('should sanitize arrays', () => {
      mockReq.body = {
        tags: ['<script>alert("xss")</script>tag1', 'tag2'],
      };

      inputSanitizationMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockReq.body.tags[0]).toBe('tag1');
      expect(mockReq.body.tags[1]).toBe('tag2');
      expect(mockNext).toHaveBeenCalled();
    });
  });

  describe('requestValidationMiddleware', () => {
    it('should validate content type for POST requests', () => {
      mockReq.method = 'POST';
      (mockReq.get as jest.Mock).mockReturnValue('text/plain');

      requestValidationMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({
        code: 'INVALID_CONTENT_TYPE',
      }));
    });

    it('should allow valid content types', () => {
      mockReq.method = 'POST';
      (mockReq.get as jest.Mock).mockImplementation((header) => {
        if (header === 'Content-Type') return 'application/json';
        if (header === 'User-Agent') return 'Test Agent';
        return undefined;
      });

      requestValidationMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith();
    });

    it('should require User-Agent header', () => {
      (mockReq.get as jest.Mock).mockReturnValue(undefined);

      requestValidationMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({
        code: 'MISSING_HEADERS',
      }));
    });
  });

  describe('ipFilterMiddleware', () => {
    it('should allow requests from non-blacklisted IPs', () => {
      process.env.BLACKLISTED_IPS = '192.168.1.100,10.0.0.1';
      Object.defineProperty(mockReq, 'ip', { value: '127.0.0.1', writable: true });

      ipFilterMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it('should block requests from blacklisted IPs', () => {
      process.env.BLACKLISTED_IPS = '192.168.1.100,127.0.0.1';
      Object.defineProperty(mockReq, 'ip', { value: '127.0.0.1', writable: true });

      ipFilterMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
        success: false,
        error: expect.objectContaining({
          code: 'IP_BLOCKED',
        }),
      }));
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe('securityLoggingMiddleware', () => {
    it('should log suspicious requests', () => {
      mockReq.body = { query: 'SELECT * FROM users' };
      Object.defineProperty(mockReq, 'path', { value: '/api/search', writable: true });

      securityLoggingMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalled();
    });

    it('should log authentication attempts', () => {
      Object.defineProperty(mockReq, 'path', { value: '/api/auth/login', writable: true });

      securityLoggingMiddleware(mockReq as Request, mockRes as Response, mockNext);

      expect(mockNext).toHaveBeenCalled();
    });
  });

  describe('DataEncryption', () => {
    const testKey = 'test-encryption-key-32-characters';
    const testData = 'sensitive information';

    it('should encrypt and decrypt data correctly', () => {
      const encrypted = DataEncryption.encrypt(testData, testKey);
      expect(encrypted).not.toBe(testData);
      expect(encrypted).toContain(':');

      const decrypted = DataEncryption.decrypt(encrypted, testKey);
      expect(decrypted).toBe(testData);
    });

    it('should hash data consistently', () => {
      const hash1 = DataEncryption.hash(testData);
      const hash2 = DataEncryption.hash(testData);
      
      expect(hash1).toBe(hash2);
      expect(hash1).not.toBe(testData);
      expect(hash1).toHaveLength(64); // SHA-256 produces 64-character hex string
    });

    it('should produce different hashes for different data', () => {
      const hash1 = DataEncryption.hash('data1');
      const hash2 = DataEncryption.hash('data2');
      
      expect(hash1).not.toBe(hash2);
    });
  });
});