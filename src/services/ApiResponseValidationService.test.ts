import { ApiResponseValidationService, ValidationResult } from './ApiResponseValidationService';
import { VehicleType, ProviderResponse, RideOption } from '../types';

describe('ApiResponseValidationService', () => {
  let validationService: ApiResponseValidationService;

  beforeEach(() => {
    validationService = new ApiResponseValidationService();
  });

  describe('validateProviderResponse', () => {
    it('should validate a complete successful response', () => {
      const validResponse = {
        provider: 'uber',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 10.50,
            currency: 'USD',
            totalEstimate: 12.75,
            fareBreakdown: [
              { type: 'base_fare', amount: 10.50, description: 'Base fare' },
              { type: 'tax', amount: 2.25, description: 'Tax and fees' }
            ]
          },
          estimatedArrival: 300
        },
        timestamp: new Date(),
        responseTime: 1500
      };

      const result = validationService.validateProviderResponse(validResponse, 'uber');

      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.sanitizedData).toBeDefined();
      expect(result.sanitizedData?.provider).toBe('uber');
    });

    it('should reject response with missing required fields', () => {
      const invalidResponse = {
        provider: 'uber',
        // Missing requestId, success, timestamp
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: { baseFare: 10, currency: 'USD', totalEstimate: 10 },
          estimatedArrival: 300
        }
      };

      const result = validationService.validateProviderResponse(invalidResponse, 'uber');

      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.field === 'requestId')).toBe(true);
      expect(result.errors.some(e => e.field === 'success')).toBe(true);
    });

    it('should validate error response correctly', () => {
      const errorResponse = {
        provider: 'ola',
        requestId: 'test-456',
        success: false,
        error: 'Service temporarily unavailable',
        timestamp: new Date(),
        responseTime: 500
      };

      const result = validationService.validateProviderResponse(errorResponse, 'ola');

      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.sanitizedData?.success).toBe(false);
      expect(result.sanitizedData?.error).toBe('Service temporarily unavailable');
    });

    it('should handle malformed fare data', () => {
      const malformedResponse = {
        provider: 'rapido',
        requestId: 'test-789',
        success: true,
        data: {
          vehicleType: VehicleType.BIKE,
          estimatedFare: {
            baseFare: 'invalid', // Should be number
            currency: 123, // Should be string
            totalEstimate: -5 // Should be positive
          },
          estimatedArrival: 'soon' // Should be number
        },
        timestamp: new Date(),
        responseTime: 2000
      };

      const result = validationService.validateProviderResponse(malformedResponse, 'rapido');

      expect(result.isValid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some(e => e.field.includes('baseFare'))).toBe(true);
      expect(result.errors.some(e => e.field.includes('estimatedArrival'))).toBe(true);
    });

    it('should sanitize response with partial data', () => {
      const partialResponse = {
        provider: 'uber',
        requestId: 'test-partial',
        success: true,
        data: {
          vehicleType: VehicleType.PREMIUM,
          estimatedFare: {
            baseFare: 15.00,
            currency: 'USD'
            // Missing totalEstimate
          },
          estimatedArrival: 420
        },
        timestamp: new Date(),
        responseTime: 1200
      };

      const result = validationService.validateProviderResponse(partialResponse, 'uber');

      expect(result.isValid).toBe(false); // Missing required totalEstimate
      expect(result.errors.some(e => e.field.includes('totalEstimate'))).toBe(true);
    });

    it('should validate vehicle type enum', () => {
      const invalidVehicleTypeResponse = {
        provider: 'ola',
        requestId: 'test-vehicle',
        success: true,
        data: {
          vehicleType: 'invalid_type',
          estimatedFare: {
            baseFare: 8.00,
            currency: 'INR',
            totalEstimate: 10.00
          },
          estimatedArrival: 240
        },
        timestamp: new Date(),
        responseTime: 800
      };

      const result = validationService.validateProviderResponse(invalidVehicleTypeResponse, 'ola');

      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.field === 'data.vehicleType')).toBe(true);
    });

    it('should handle provider name mismatch', () => {
      const mismatchResponse = {
        provider: 'uber',
        requestId: 'test-mismatch',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 12.00,
            currency: 'USD',
            totalEstimate: 15.00
          },
          estimatedArrival: 360
        },
        timestamp: new Date(),
        responseTime: 1000
      };

      const result = validationService.validateProviderResponse(mismatchResponse, 'ola'); // Expected ola, got uber

      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.field === 'provider')).toBe(true);
    });

    it('should validate fare breakdown array', () => {
      const responseWithBreakdown = {
        provider: 'rapido',
        requestId: 'test-breakdown',
        success: true,
        data: {
          vehicleType: VehicleType.BIKE,
          estimatedFare: {
            baseFare: 5.00,
            currency: 'INR',
            totalEstimate: 7.50,
            fareBreakdown: [
              { type: 'base', amount: 5.00, description: 'Base fare' },
              { type: 'tax', amount: 'invalid', description: 'Tax' }, // Invalid amount
              { type: 'surge' } // Missing required fields
            ]
          },
          estimatedArrival: 180
        },
        timestamp: new Date(),
        responseTime: 600
      };

      const result = validationService.validateProviderResponse(responseWithBreakdown, 'rapido');

      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.field.includes('fareBreakdown'))).toBe(true);
    });

    it('should generate warnings for unusual but valid data', () => {
      const unusualResponse = {
        provider: 'uber',
        requestId: 'test-unusual',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 50.00,
            currency: 'USD',
            totalEstimate: 45.00, // Less than base fare - unusual but not invalid
            surgeMultiplier: 0.9 // Less than 1.0 - unusual
          },
          estimatedArrival: 3600 // 1 hour - long but valid
        },
        timestamp: new Date(Date.now() - 400000), // 6+ minutes old
        responseTime: 25000 // 25 seconds - slow but valid
      };

      const result = validationService.validateProviderResponse(unusualResponse, 'uber');

      expect(result.isValid).toBe(true);
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.warnings.some(w => w.includes('less than base fare'))).toBe(true);
      expect(result.warnings.some(w => w.includes('less than 1.0'))).toBe(true);
    });

    it('should handle null and undefined responses', () => {
      const nullResult = validationService.validateProviderResponse(null, 'uber');
      expect(nullResult.isValid).toBe(false);

      const undefinedResult = validationService.validateProviderResponse(undefined, 'uber');
      expect(undefinedResult.isValid).toBe(false);

      const arrayResult = validationService.validateProviderResponse([], 'uber');
      expect(arrayResult.isValid).toBe(false);
    });
  });

  describe('validateMultipleResponses', () => {
    it('should validate multiple responses in batch', () => {
      const responses = [
        {
          provider: 'uber',
          requestId: 'batch-1',
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: { baseFare: 10, currency: 'USD', totalEstimate: 12 },
            estimatedArrival: 300
          },
          timestamp: new Date(),
          responseTime: 1000
        },
        {
          provider: 'ola',
          requestId: 'batch-2',
          success: false,
          error: 'No drivers available',
          timestamp: new Date(),
          responseTime: 500
        }
      ];

      const results = validationService.validateMultipleResponses(responses, ['uber', 'ola']);

      expect(results).toHaveLength(2);
      expect(results[0].isValid).toBe(true);
      expect(results[1].isValid).toBe(true);
    });
  });

  describe('configuration', () => {
    it('should allow updating validation configuration', () => {
      const newConfig = {
        strictMode: true,
        maxResponseTime: 5000
      };

      validationService.updateConfig(newConfig);
      const config = validationService.getConfig();

      expect(config.strictMode).toBe(true);
      expect(config.maxResponseTime).toBe(5000);
    });
  });

  describe('edge cases', () => {
    it('should handle responses with extra fields', () => {
      const responseWithExtraFields = {
        provider: 'uber',
        requestId: 'test-extra',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 10.00,
            currency: 'USD',
            totalEstimate: 12.00
          },
          estimatedArrival: 300,
          extraField: 'should be ignored'
        },
        timestamp: new Date(),
        responseTime: 1000,
        anotherExtraField: 123
      };

      const result = validationService.validateProviderResponse(responseWithExtraFields, 'uber');

      expect(result.isValid).toBe(true);
      // Extra fields should be preserved in sanitized data
      expect(result.sanitizedData).toBeDefined();
    });

    it('should handle very large numeric values', () => {
      const largeValueResponse = {
        provider: 'uber',
        requestId: 'test-large',
        success: true,
        data: {
          vehicleType: VehicleType.LUXURY,
          estimatedFare: {
            baseFare: 999999,
            currency: 'USD',
            totalEstimate: 1000000
          },
          estimatedArrival: 10000 // Very long wait
        },
        timestamp: new Date(),
        responseTime: 50000 // Very slow response
      };

      const result = validationService.validateProviderResponse(largeValueResponse, 'uber');

      // Should be valid but with warnings
      expect(result.isValid).toBe(true);
      expect(result.warnings.length).toBeGreaterThan(0);
    });
  });
});