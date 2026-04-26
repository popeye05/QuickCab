import { ComparisonEngine } from './ComparisonEngine';
import { 
  ProviderResponse, 
  RideOption, 
  VehicleType, 
  FareDetails,
  NormalizedRide,
  SortCriteria,
  FilterOptions
} from '../types';

describe('ComparisonEngine', () => {
  let comparisonEngine: ComparisonEngine;

  beforeEach(() => {
    comparisonEngine = new ComparisonEngine({
      defaultCurrency: 'USD',
      defaultConfidenceScore: 0.8,
      enableDetailedLogging: false
    });
  });

  describe('normalizeData', () => {
    it('should normalize valid provider responses correctly', async () => {
      const mockResponses: ProviderResponse[] = [
        {
          provider: 'uber',
          requestId: 'test-123',
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: {
              baseFare: 10.50,
              currency: 'USD',
              totalEstimate: 12.75,
              surgeMultiplier: 1.2
            },
            estimatedArrival: 300
          },
          timestamp: new Date(),
          responseTime: 1500
        },
        {
          provider: 'ola',
          requestId: 'test-123',
          success: true,
          data: {
            vehicleType: VehicleType.PREMIUM,
            estimatedFare: {
              baseFare: 15.00,
              currency: 'USD',
              totalEstimate: 18.50
            },
            estimatedArrival: 420
          },
          timestamp: new Date(),
          responseTime: 2000
        }
      ];

      const result = await comparisonEngine.normalizeData(mockResponses);

      expect(result).toHaveLength(2);
      
      // Check first normalized ride (Uber)
      expect(result[0]).toMatchObject({
        provider: 'uber',
        vehicleType: VehicleType.ECONOMY,
        price: 12.75,
        currency: 'USD',
        estimatedArrival: 300
      });
      expect(result[0].confidence).toBeGreaterThan(0);
      expect(result[0].deepLink).toContain('uber://');
      expect(result[0].originalResponse).toBe(mockResponses[0]);

      // Check second normalized ride (Ola)
      expect(result[1]).toMatchObject({
        provider: 'ola',
        vehicleType: VehicleType.PREMIUM,
        price: 18.50,
        currency: 'USD',
        estimatedArrival: 420
      });
      expect(result[1].originalResponse).toBe(mockResponses[1]);
    });

    it('should handle empty responses array', async () => {
      const result = await comparisonEngine.normalizeData([]);
      expect(result).toEqual([]);
    });

    it('should skip failed provider responses', async () => {
      const mockResponses: ProviderResponse[] = [
        {
          provider: 'uber',
          requestId: 'test-123',
          success: false,
          error: 'API timeout',
          timestamp: new Date(),
          responseTime: 5000
        },
        {
          provider: 'ola',
          requestId: 'test-123',
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: {
              baseFare: 10.00,
              currency: 'USD',
              totalEstimate: 10.00
            },
            estimatedArrival: 300
          },
          timestamp: new Date(),
          responseTime: 1000
        }
      ];

      const result = await comparisonEngine.normalizeData(mockResponses);

      expect(result).toHaveLength(1);
      expect(result[0].provider).toBe('ola');
    });

    it('should handle missing data gracefully with defaults', async () => {
      const mockResponse: ProviderResponse = {
        provider: 'test-provider',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 0, // Invalid price
            currency: '', // Invalid currency
            totalEstimate: 0
          },
          estimatedArrival: -100 // Invalid arrival time
        },
        timestamp: new Date(),
        responseTime: 1000
      };

      const result = await comparisonEngine.normalizeData([mockResponse]);

      expect(result).toHaveLength(1);
      expect(result[0].price).toBe(0); // Fallback price
      expect(result[0].currency).toBe('USD'); // Default currency
      expect(result[0].estimatedArrival).toBe(300); // Default 5 minutes
    });

    it('should use baseFare with surge multiplier when totalEstimate is missing', async () => {
      const mockResponse: ProviderResponse = {
        provider: 'uber',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 10.00,
            currency: 'USD',
            totalEstimate: 0, // Missing total estimate
            surgeMultiplier: 1.5
          },
          estimatedArrival: 300
        },
        timestamp: new Date(),
        responseTime: 1000
      };

      const result = await comparisonEngine.normalizeData([mockResponse]);

      expect(result).toHaveLength(1);
      expect(result[0].price).toBe(15.00); // baseFare * surgeMultiplier
    });

    it('should calculate price from fareBreakdown when other prices are missing', async () => {
      const mockResponse: ProviderResponse = {
        provider: 'ola',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: VehicleType.PREMIUM,
          estimatedFare: {
            baseFare: 0,
            currency: 'USD',
            totalEstimate: 0,
            fareBreakdown: [
              { type: 'base', amount: 8.00, description: 'Base fare' },
              { type: 'tax', amount: 1.50, description: 'Tax' },
              { type: 'fee', amount: 0.50, description: 'Service fee' }
            ]
          },
          estimatedArrival: 300
        },
        timestamp: new Date(),
        responseTime: 1000
      };

      const result = await comparisonEngine.normalizeData([mockResponse]);

      expect(result).toHaveLength(1);
      expect(result[0].price).toBe(10.00); // Sum of fareBreakdown
    });

    it('should handle invalid vehicle types with default fallback', async () => {
      const mockResponse: ProviderResponse = {
        provider: 'test-provider',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: 'invalid-type' as VehicleType,
          estimatedFare: {
            baseFare: 10.00,
            currency: 'USD',
            totalEstimate: 10.00
          },
          estimatedArrival: 300
        },
        timestamp: new Date(),
        responseTime: 1000
      };

      const result = await comparisonEngine.normalizeData([mockResponse]);

      expect(result).toHaveLength(1);
      expect(result[0].vehicleType).toBe(VehicleType.ECONOMY); // Default fallback
    });

    it('should adjust arrival times that are out of reasonable bounds', async () => {
      const mockResponses: ProviderResponse[] = [
        {
          provider: 'test1',
          requestId: 'test-123',
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: {
              baseFare: 10.00,
              currency: 'USD',
              totalEstimate: 10.00
            },
            estimatedArrival: 30 // Too short (under 1 minute)
          },
          timestamp: new Date(),
          responseTime: 1000
        },
        {
          provider: 'test2',
          requestId: 'test-123',
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: {
              baseFare: 10.00,
              currency: 'USD',
              totalEstimate: 10.00
            },
            estimatedArrival: 10000 // Too long (over 2 hours)
          },
          timestamp: new Date(),
          responseTime: 1000
        }
      ];

      const result = await comparisonEngine.normalizeData(mockResponses);

      expect(result).toHaveLength(2);
      expect(result[0].estimatedArrival).toBe(60); // Adjusted to minimum (1 minute)
      expect(result[1].estimatedArrival).toBe(7200); // Adjusted to maximum (2 hours)
    });

    it('should calculate confidence scores based on data completeness', async () => {
      const completeResponse: ProviderResponse = {
        provider: 'uber',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 10.00,
            currency: 'USD',
            totalEstimate: 12.00,
            fareBreakdown: [
              { type: 'base', amount: 10.00, description: 'Base fare' }
            ]
          },
          estimatedArrival: 300,
          driverInfo: {
            name: 'John Doe',
            rating: 4.8
          },
          vehicleInfo: {
            make: 'Toyota',
            model: 'Camry',
            color: 'Blue',
            licensePlate: 'ABC123'
          }
        },
        timestamp: new Date(),
        responseTime: 1000 // Fast response
      };

      const incompleteResponse: ProviderResponse = {
        provider: 'ola',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 10.00,
            currency: 'USD',
            totalEstimate: 0 // Missing total estimate
          },
          estimatedArrival: 300
          // Missing driver and vehicle info
        },
        timestamp: new Date(),
        responseTime: 6000 // Slow response
      };

      const result = await comparisonEngine.normalizeData([completeResponse, incompleteResponse]);

      expect(result).toHaveLength(2);
      expect(result[0].confidence).toBeGreaterThan(result[1].confidence);
    });

    it('should preserve original response data', async () => {
      const mockResponse: ProviderResponse = {
        provider: 'uber',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 10.00,
            currency: 'USD',
            totalEstimate: 12.00
          },
          estimatedArrival: 300
        },
        timestamp: new Date(),
        responseTime: 1000
      };

      const result = await comparisonEngine.normalizeData([mockResponse]);

      expect(result).toHaveLength(1);
      expect(result[0].originalResponse).toBe(mockResponse);
      expect(result[0].originalResponse.data).toBe(mockResponse.data);
    });

    it('should handle null or undefined responses gracefully', async () => {
      const mockResponses = [
        null,
        undefined,
        {
          provider: 'valid-provider',
          requestId: 'test-123',
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: {
              baseFare: 10.00,
              currency: 'USD',
              totalEstimate: 10.00
            },
            estimatedArrival: 300
          },
          timestamp: new Date(),
          responseTime: 1000
        }
      ] as any;

      // Should not throw an error
      const result = await comparisonEngine.normalizeData(mockResponses);
      
      // Should only process the valid response
      expect(result).toHaveLength(1);
      expect(result[0].provider).toBe('valid-provider');
    });
  });

  describe('configuration management', () => {
    it('should update configuration correctly', () => {
      const newConfig = {
        defaultCurrency: 'EUR',
        defaultConfidenceScore: 0.9
      };

      comparisonEngine.updateConfig(newConfig);
      const config = comparisonEngine.getConfig();

      expect(config.defaultCurrency).toBe('EUR');
      expect(config.defaultConfidenceScore).toBe(0.9);
    });

    it('should return health check status', async () => {
      const health = await comparisonEngine.healthCheck();

      expect(health.status).toBe('healthy');
      expect(health.config).toBeDefined();
    });
  });

  describe('edge cases and error handling', () => {
    it('should handle responses with missing data property', async () => {
      const mockResponse: ProviderResponse = {
        provider: 'test-provider',
        requestId: 'test-123',
        success: true,
        // data property is missing
        timestamp: new Date(),
        responseTime: 1000
      } as any;

      const result = await comparisonEngine.normalizeData([mockResponse]);
      expect(result).toHaveLength(0); // Should skip this response
    });

    it('should round prices to 2 decimal places', async () => {
      const mockResponse: ProviderResponse = {
        provider: 'test-provider',
        requestId: 'test-123',
        success: true,
        data: {
          vehicleType: VehicleType.ECONOMY,
          estimatedFare: {
            baseFare: 10.123456,
            currency: 'USD',
            totalEstimate: 12.987654
          },
          estimatedArrival: 300
        },
        timestamp: new Date(),
        responseTime: 1000
      };

      const result = await comparisonEngine.normalizeData([mockResponse]);

      expect(result).toHaveLength(1);
      expect(result[0].price).toBe(12.99); // Rounded to 2 decimal places
    });

    it('should handle invalid currency formats', async () => {
      const mockResponses: ProviderResponse[] = [
        {
          provider: 'test1',
          requestId: 'test-123',
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: {
              baseFare: 10.00,
              currency: 'US', // Too short
              totalEstimate: 10.00
            },
            estimatedArrival: 300
          },
          timestamp: new Date(),
          responseTime: 1000
        },
        {
          provider: 'test2',
          requestId: 'test-123',
          success: true,
          data: {
            vehicleType: VehicleType.ECONOMY,
            estimatedFare: {
              baseFare: 10.00,
              currency: 'DOLLAR', // Too long
              totalEstimate: 10.00
            },
            estimatedArrival: 300
          },
          timestamp: new Date(),
          responseTime: 1000
        }
      ];

      const result = await comparisonEngine.normalizeData(mockResponses);

      expect(result).toHaveLength(2);
      expect(result[0].currency).toBe('USD'); // Default fallback
      expect(result[1].currency).toBe('USD'); // Default fallback
    });
  });

  describe('sortResults', () => {
    let mockRides: NormalizedRide[];

    beforeEach(() => {
      mockRides = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 15.50,
          currency: 'USD',
          estimatedArrival: 420,
          confidence: 0.85,
          deepLink: 'uber://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'ola',
          vehicleType: VehicleType.PREMIUM,
          price: 12.00,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.90,
          deepLink: 'ola://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'rapido',
          vehicleType: VehicleType.BIKE,
          price: 8.50,
          currency: 'USD',
          estimatedArrival: 180,
          confidence: 0.75,
          deepLink: 'rapido://book',
          originalResponse: {} as ProviderResponse
        }
      ];
    });

    it('should sort by price (cheapest first)', () => {
      const result = comparisonEngine.sortResults(mockRides, SortCriteria.PRICE);

      expect(result).toHaveLength(3);
      expect(result[0].provider).toBe('rapido'); // $8.50
      expect(result[1].provider).toBe('ola');    // $12.00
      expect(result[2].provider).toBe('uber');   // $15.50
    });

    it('should sort by time (fastest first)', () => {
      const result = comparisonEngine.sortResults(mockRides, SortCriteria.TIME);

      expect(result).toHaveLength(3);
      expect(result[0].provider).toBe('rapido'); // 180 seconds
      expect(result[1].provider).toBe('ola');    // 300 seconds
      expect(result[2].provider).toBe('uber');   // 420 seconds
    });

    it('should sort by rating/confidence (highest first)', () => {
      const result = comparisonEngine.sortResults(mockRides, SortCriteria.RATING);

      expect(result).toHaveLength(3);
      expect(result[0].provider).toBe('ola');    // 0.90 confidence
      expect(result[1].provider).toBe('uber');   // 0.85 confidence
      expect(result[2].provider).toBe('rapido'); // 0.75 confidence
    });

    it('should sort by provider preference', () => {
      const result = comparisonEngine.sortResults(mockRides, SortCriteria.PROVIDER_PREFERENCE);

      expect(result).toHaveLength(3);
      expect(result[0].provider).toBe('uber');   // Priority 1
      expect(result[1].provider).toBe('ola');    // Priority 2
      expect(result[2].provider).toBe('rapido'); // Priority 3
    });

    it('should handle empty rides array', () => {
      const result = comparisonEngine.sortResults([], SortCriteria.PRICE);
      expect(result).toEqual([]);
    });

    it('should handle null/undefined criteria gracefully', () => {
      const result = comparisonEngine.sortResults(mockRides, null as any);
      expect(result).toHaveLength(3);
      // Should return original order
      expect(result[0].provider).toBe('uber');
      expect(result[1].provider).toBe('ola');
      expect(result[2].provider).toBe('rapido');
    });

    it('should use secondary sort criteria for ties', () => {
      const ridesWithSamePrice = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 10.00,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.80,
          deepLink: 'uber://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'ola',
          vehicleType: VehicleType.ECONOMY,
          price: 10.00,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.90,
          deepLink: 'ola://book',
          originalResponse: {} as ProviderResponse
        }
      ];

      const result = comparisonEngine.sortResults(ridesWithSamePrice, SortCriteria.PRICE);
      
      // Same price, so should sort by confidence (higher confidence first for price sort)
      expect(result[0].confidence).toBeGreaterThan(result[1].confidence);
    });
  });

  describe('filterResults', () => {
    let mockRides: NormalizedRide[];

    beforeEach(() => {
      mockRides = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 15.50,
          currency: 'USD',
          estimatedArrival: 420,
          confidence: 0.85,
          deepLink: 'uber://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'ola',
          vehicleType: VehicleType.PREMIUM,
          price: 25.00,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.90,
          deepLink: 'ola://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'rapido',
          vehicleType: VehicleType.BIKE,
          price: 8.50,
          currency: 'USD',
          estimatedArrival: 180,
          confidence: 0.75,
          deepLink: 'rapido://book',
          originalResponse: {} as ProviderResponse
        }
      ];
    });

    it('should filter by vehicle types', () => {
      const filters: FilterOptions = {
        vehicleTypes: [VehicleType.ECONOMY, VehicleType.BIKE]
      };

      const result = comparisonEngine.filterResults(mockRides, filters);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.provider)).toEqual(['uber', 'rapido']);
    });

    it('should filter by price range', () => {
      const filters: FilterOptions = {
        priceRange: { min: 10.00, max: 20.00 }
      };

      const result = comparisonEngine.filterResults(mockRides, filters);

      expect(result).toHaveLength(1);
      expect(result[0].provider).toBe('uber'); // $15.50 is within range
    });

    it('should filter by maximum wait time', () => {
      const filters: FilterOptions = {
        maxWaitTime: 350 // 5 minutes 50 seconds
      };

      const result = comparisonEngine.filterResults(mockRides, filters);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.provider)).toEqual(['ola', 'rapido']); // 300s and 180s
    });

    it('should filter by preferred providers', () => {
      const filters: FilterOptions = {
        providers: ['uber', 'rapido']
      };

      const result = comparisonEngine.filterResults(mockRides, filters);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.provider)).toEqual(['uber', 'rapido']);
    });

    it('should apply multiple filters simultaneously', () => {
      const filters: FilterOptions = {
        vehicleTypes: [VehicleType.ECONOMY, VehicleType.PREMIUM],
        priceRange: { min: 10.00, max: 30.00 },
        maxWaitTime: 450, // Increased to include uber (420s)
        providers: ['uber', 'ola']
      };

      const result = comparisonEngine.filterResults(mockRides, filters);

      expect(result).toHaveLength(2);
      expect(result.map(r => r.provider)).toEqual(['uber', 'ola']);
    });

    it('should return empty array when no rides match filters', () => {
      const filters: FilterOptions = {
        vehicleTypes: [VehicleType.LUXURY], // No luxury vehicles in mock data
        priceRange: { min: 100.00, max: 200.00 } // No rides in this price range
      };

      const result = comparisonEngine.filterResults(mockRides, filters);

      expect(result).toHaveLength(0);
    });

    it('should return all rides when no filters are provided', () => {
      const result = comparisonEngine.filterResults(mockRides, {});

      expect(result).toHaveLength(3);
      expect(result).toEqual(mockRides);
    });

    it('should handle empty rides array', () => {
      const filters: FilterOptions = {
        vehicleTypes: [VehicleType.ECONOMY]
      };

      const result = comparisonEngine.filterResults([], filters);
      expect(result).toEqual([]);
    });

    it('should handle null/undefined filters gracefully', () => {
      const result = comparisonEngine.filterResults(mockRides, null as any);
      expect(result).toHaveLength(3);
    });
  });

  describe('calculateSavings', () => {
    it('should calculate savings correctly for multiple rides', () => {
      const mockRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 15.50,
          currency: 'USD',
          estimatedArrival: 420,
          confidence: 0.85,
          deepLink: 'uber://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'ola',
          vehicleType: VehicleType.PREMIUM,
          price: 25.00, // Most expensive
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.90,
          deepLink: 'ola://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'rapido',
          vehicleType: VehicleType.BIKE,
          price: 8.50, // Cheapest
          currency: 'USD',
          estimatedArrival: 180,
          confidence: 0.75,
          deepLink: 'rapido://book',
          originalResponse: {} as ProviderResponse
        }
      ];

      const result = comparisonEngine.calculateSavings(mockRides);

      expect(result.totalSavings).toBe(16.50); // $25.00 - $8.50
      expect(result.percentageSavings).toBe(66.00); // (16.50 / 25.00) * 100
      expect(result.cheapestOption.provider).toBe('rapido');
      expect(result.cheapestOption.price).toBe(8.50);
      expect(result.cheapestOption.savings).toBe(16.50);
      expect(result.mostExpensiveOption.provider).toBe('ola');
      expect(result.mostExpensiveOption.price).toBe(25.00);
      expect(result.mostExpensiveOption.savings).toBe(0);
    });

    it('should handle single ride correctly', () => {
      const mockRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 15.50,
          currency: 'USD',
          estimatedArrival: 420,
          confidence: 0.85,
          deepLink: 'uber://book',
          originalResponse: {} as ProviderResponse
        }
      ];

      const result = comparisonEngine.calculateSavings(mockRides);

      expect(result.totalSavings).toBe(0); // No savings with single ride
      expect(result.percentageSavings).toBe(0);
      expect(result.cheapestOption.provider).toBe('uber');
      expect(result.mostExpensiveOption.provider).toBe('uber');
    });

    it('should handle rides with same price', () => {
      const mockRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 15.00,
          currency: 'USD',
          estimatedArrival: 420,
          confidence: 0.85,
          deepLink: 'uber://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'ola',
          vehicleType: VehicleType.PREMIUM,
          price: 15.00,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.90,
          deepLink: 'ola://book',
          originalResponse: {} as ProviderResponse
        }
      ];

      const result = comparisonEngine.calculateSavings(mockRides);

      expect(result.totalSavings).toBe(0);
      expect(result.percentageSavings).toBe(0);
    });

    it('should throw error for empty rides array', () => {
      expect(() => {
        comparisonEngine.calculateSavings([]);
      }).toThrow('Cannot calculate savings for empty ride list');
    });

    it('should round savings to 2 decimal places', () => {
      const mockRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 15.333,
          currency: 'USD',
          estimatedArrival: 420,
          confidence: 0.85,
          deepLink: 'uber://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'ola',
          vehicleType: VehicleType.PREMIUM,
          price: 8.666,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.90,
          deepLink: 'ola://book',
          originalResponse: {} as ProviderResponse
        }
      ];

      const result = comparisonEngine.calculateSavings(mockRides);

      expect(result.totalSavings).toBe(6.67); // Rounded to 2 decimal places
      expect(result.percentageSavings).toBe(43.48); // Rounded percentage
    });

    it('should handle zero price gracefully', () => {
      const mockRides: NormalizedRide[] = [
        {
          provider: 'uber',
          vehicleType: VehicleType.ECONOMY,
          price: 0,
          currency: 'USD',
          estimatedArrival: 420,
          confidence: 0.85,
          deepLink: 'uber://book',
          originalResponse: {} as ProviderResponse
        },
        {
          provider: 'ola',
          vehicleType: VehicleType.PREMIUM,
          price: 15.00,
          currency: 'USD',
          estimatedArrival: 300,
          confidence: 0.90,
          deepLink: 'ola://book',
          originalResponse: {} as ProviderResponse
        }
      ];

      const result = comparisonEngine.calculateSavings(mockRides);

      expect(result.totalSavings).toBe(15.00);
      expect(result.percentageSavings).toBe(100.00); // 100% savings
      expect(result.cheapestOption.price).toBe(0);
      expect(result.mostExpensiveOption.price).toBe(15.00);
    });
  });
});