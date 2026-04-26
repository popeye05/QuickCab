import { 
  ProviderResponse, 
  NormalizedRide, 
  RideOption, 
  VehicleType, 
  SortCriteria, 
  FilterOptions, 
  SavingsInfo,
  FareDetails 
} from '../types';
import { logger } from '../utils/logger';

/**
 * Configuration for comparison engine
 */
interface ComparisonConfig {
  defaultCurrency: string;
  defaultConfidenceScore: number;
  maxNormalizationAttempts: number;
  enableDetailedLogging: boolean;
}

/**
 * Normalization result for tracking success/failure
 */
interface NormalizationResult {
  normalized: NormalizedRide[];
  successful: number;
  failed: number;
  errors: string[];
}

/**
 * Service responsible for data normalization, sorting, and filtering of ride options
 * Converts provider-specific data to unified format while preserving original details
 */
export class ComparisonEngine {
  private config: ComparisonConfig;

  constructor(config?: Partial<ComparisonConfig>) {
    this.config = {
      defaultCurrency: 'USD',
      defaultConfidenceScore: 0.8,
      maxNormalizationAttempts: 3,
      enableDetailedLogging: false,
      ...config
    };

    logger.info('ComparisonEngine initialized', { config: this.config });
  }

  /**
   * Normalize provider responses into unified format
   * Requirement 4.1: Normalize all data into unified Normalized_Data format
   * Requirement 4.2: Standardize pricing, timing, and vehicle type information
   * Requirement 4.3: Preserve original provider-specific details
   * Requirement 4.4: Handle missing or incomplete data gracefully with appropriate defaults
   */
  async normalizeData(responses: ProviderResponse[]): Promise<NormalizedRide[]> {
    logger.info('Starting data normalization', { responseCount: responses.length });

    if (!responses || responses.length === 0) {
      logger.warn('No responses provided for normalization');
      return [];
    }

    const result: NormalizationResult = {
      normalized: [],
      successful: 0,
      failed: 0,
      errors: []
    };

    // Process each provider response
    for (const response of responses) {
      try {
        // Skip null/undefined responses
        if (!response) {
          result.failed++;
          result.errors.push('null/undefined response');
          continue;
        }

        // Skip failed responses but log them
        if (!response.success || !response.data) {
          logger.warn('Skipping failed provider response', {
            provider: response.provider,
            error: response.error,
            requestId: response.requestId
          });
          result.failed++;
          result.errors.push(`${response.provider}: ${response.error || 'No data available'}`);
          continue;
        }

        // Normalize the successful response
        const normalizedRide = await this.normalizeProviderResponse(response);
        
        if (normalizedRide) {
          result.normalized.push(normalizedRide);
          result.successful++;
          
          if (this.config.enableDetailedLogging) {
            logger.debug('Successfully normalized provider response', {
              provider: response.provider,
              originalPrice: response.data.estimatedFare.totalEstimate,
              normalizedPrice: normalizedRide.price,
              vehicleType: normalizedRide.vehicleType
            });
          }
        } else {
          result.failed++;
          result.errors.push(`${response.provider}: Normalization returned null`);
        }

      } catch (error) {
        result.failed++;
        const errorMessage = error instanceof Error ? error.message : 'Unknown normalization error';
        const providerName = response?.provider || 'unknown-provider';
        result.errors.push(`${providerName}: ${errorMessage}`);
        
        logger.error('Failed to normalize provider response', {
          provider: providerName,
          requestId: response?.requestId || 'unknown',
          error: errorMessage
        });
      }
    }

    logger.info('Data normalization completed', {
      totalResponses: responses.length,
      successful: result.successful,
      failed: result.failed,
      successRate: result.successful / responses.length
    });

    // Log errors if any occurred
    if (result.errors.length > 0) {
      logger.warn('Normalization errors occurred', { errors: result.errors });
    }

    return result.normalized;
  }

  /**
   * Normalize a single provider response
   */
  private async normalizeProviderResponse(response: ProviderResponse): Promise<NormalizedRide | null> {
    if (!response.data) {
      return null;
    }

    const rideOption = response.data;

    try {
      // Normalize pricing information
      const normalizedPrice = this.normalizePricing(rideOption.estimatedFare);
      
      // Normalize vehicle type
      const normalizedVehicleType = this.normalizeVehicleType(
        rideOption.vehicleType, 
        response.provider
      );
      
      // Normalize timing information
      const normalizedArrival = this.normalizeArrivalTime(rideOption.estimatedArrival);
      
      // Generate deep link (with fallback)
      const deepLink = this.generateDeepLink(response.provider, rideOption);
      
      // Calculate confidence score
      const confidence = this.calculateConfidenceScore(rideOption, response);
      
      // Determine currency (with fallback to default)
      const currency = this.normalizeCurrency(rideOption.estimatedFare.currency);

      const normalizedRide: NormalizedRide = {
        provider: response.provider,
        vehicleType: normalizedVehicleType,
        price: normalizedPrice,
        currency: currency,
        estimatedArrival: normalizedArrival,
        confidence: confidence,
        deepLink: deepLink,
        originalResponse: response // Requirement 4.3: Preserve original provider details
      };

      return normalizedRide;

    } catch (error) {
      logger.error('Error during individual response normalization', {
        provider: response.provider,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      return null;
    }
  }

  /**
   * Normalize pricing information with fallback defaults
   * Requirement 4.4: Handle missing fields with appropriate defaults
   */
  private normalizePricing(fareDetails: FareDetails): number {
    // Try to get the most accurate price estimate
    if (fareDetails.totalEstimate && fareDetails.totalEstimate > 0) {
      return Math.round(fareDetails.totalEstimate * 100) / 100; // Round to 2 decimal places
    }
    
    // Fallback to base fare
    if (fareDetails.baseFare && fareDetails.baseFare > 0) {
      // Apply surge multiplier if available
      const surgeMultiplier = fareDetails.surgeMultiplier || 1;
      return Math.round(fareDetails.baseFare * surgeMultiplier * 100) / 100;
    }
    
    // Last resort: calculate from fare breakdown
    if (fareDetails.fareBreakdown && fareDetails.fareBreakdown.length > 0) {
      const total = fareDetails.fareBreakdown.reduce((sum, component) => sum + component.amount, 0);
      if (total > 0) {
        return Math.round(total * 100) / 100;
      }
    }
    
    // Default fallback price (this should rarely happen)
    logger.warn('Using default fallback price for fare normalization', { fareDetails });
    return 0;
  }

  /**
   * Normalize vehicle type with provider-specific mapping
   * Requirement 4.2: Standardize vehicle type information across all providers
   */
  private normalizeVehicleType(vehicleType: VehicleType, provider: string): VehicleType {
    // Vehicle type should already be normalized by provider adapters,
    // but we can add additional validation and provider-specific corrections here
    
    if (!vehicleType) {
      logger.warn('Missing vehicle type, using default', { provider });
      return VehicleType.ECONOMY; // Default fallback
    }

    // Validate that the vehicle type is a valid enum value
    if (!Object.values(VehicleType).includes(vehicleType)) {
      logger.warn('Invalid vehicle type, using default', { 
        provider, 
        invalidType: vehicleType 
      });
      return VehicleType.ECONOMY;
    }

    return vehicleType;
  }

  /**
   * Normalize arrival time with validation and defaults
   * Requirement 4.4: Handle missing fields with appropriate defaults
   */
  private normalizeArrivalTime(estimatedArrival: number): number {
    // Validate arrival time
    if (!estimatedArrival || estimatedArrival <= 0) {
      logger.warn('Invalid arrival time, using default', { estimatedArrival });
      return 300; // Default 5 minutes in seconds
    }

    // Ensure reasonable bounds (between 1 minute and 2 hours)
    const minArrival = 60; // 1 minute
    const maxArrival = 7200; // 2 hours
    
    if (estimatedArrival < minArrival) {
      logger.warn('Arrival time too short, adjusting', { 
        original: estimatedArrival, 
        adjusted: minArrival 
      });
      return minArrival;
    }
    
    if (estimatedArrival > maxArrival) {
      logger.warn('Arrival time too long, adjusting', { 
        original: estimatedArrival, 
        adjusted: maxArrival 
      });
      return maxArrival;
    }

    return Math.round(estimatedArrival);
  }

  /**
   * Normalize currency code with fallback
   */
  private normalizeCurrency(currency?: string): string {
    if (!currency || currency.trim().length === 0) {
      return this.config.defaultCurrency;
    }

    // Convert to uppercase and validate format
    const normalizedCurrency = currency.trim().toUpperCase();
    
    // Basic validation - should be 3 characters
    if (normalizedCurrency.length !== 3) {
      logger.warn('Invalid currency format, using default', { 
        original: currency, 
        default: this.config.defaultCurrency 
      });
      return this.config.defaultCurrency;
    }

    return normalizedCurrency;
  }

  /**
   * Generate deep link with provider-specific logic
   * This is a placeholder - actual implementation would use provider adapters
   */
  private generateDeepLink(provider: string, rideOption: RideOption): string {
    // In a real implementation, this would delegate to the provider adapter
    // For now, return a placeholder deep link
    const baseLinks: { [key: string]: string } = {
      'uber': 'uber://',
      'ola': 'ola://',
      'rapido': 'rapido://'
    };

    const baseLink = baseLinks[provider.toLowerCase()] || `${provider}://`;
    return `${baseLink}book?type=${rideOption.vehicleType}`;
  }

  /**
   * Calculate confidence score based on data completeness and provider reliability
   */
  private calculateConfidenceScore(rideOption: RideOption, response: ProviderResponse): number {
    let score = this.config.defaultConfidenceScore;

    // Adjust based on data completeness
    if (rideOption.estimatedFare.totalEstimate > 0) score += 0.1;
    if (rideOption.estimatedArrival > 0) score += 0.05;
    if (rideOption.driverInfo) score += 0.05;
    if (rideOption.vehicleInfo) score += 0.05;
    if (rideOption.estimatedFare.fareBreakdown && rideOption.estimatedFare.fareBreakdown.length > 0) score += 0.05;

    // Adjust based on response time (faster responses get higher confidence)
    if (response.responseTime < 2000) score += 0.05; // Under 2 seconds
    else if (response.responseTime > 5000) score -= 0.1; // Over 5 seconds

    // Adjust based on surge pricing (higher surge = lower confidence)
    if (rideOption.estimatedFare.surgeMultiplier && rideOption.estimatedFare.surgeMultiplier > 1.5) {
      score -= 0.1;
    }

    // Ensure score is within bounds [0, 1]
    return Math.max(0, Math.min(1, score));
  }

  /**
   * Sort normalized rides by specified criteria
   * Requirement 5.1: Sort results by user-specified criteria (price, time, provider preference)
   * Requirement 5.3: Apply multiple sorting criteria in order of user priority
   */
  sortResults(rides: NormalizedRide[], criteria: SortCriteria): NormalizedRide[] {
    if (!rides || rides.length === 0) {
      logger.warn('No rides provided for sorting');
      return [];
    }

    if (!criteria) {
      logger.warn('No sort criteria provided, returning original order');
      return [...rides];
    }

    logger.info('Sorting results by criteria', { criteria, rideCount: rides.length });

    // Create a copy to avoid mutating the original array
    const sortedRides = [...rides];

    try {
      switch (criteria) {
        case SortCriteria.PRICE:
          return this.sortByPrice(sortedRides);
        
        case SortCriteria.TIME:
          return this.sortByTime(sortedRides);
        
        case SortCriteria.RATING:
          return this.sortByRating(sortedRides);
        
        case SortCriteria.PROVIDER_PREFERENCE:
          return this.sortByProviderPreference(sortedRides);
        
        default:
          logger.warn('Unknown sort criteria, returning original order', { criteria });
          return sortedRides;
      }
    } catch (error) {
      logger.error('Error during sorting, returning original order', {
        criteria,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      return [...rides];
    }
  }

  /**
   * Filter normalized rides by specified options
   * Requirement 5.2: Provide filtering options for vehicle types, price ranges, and estimated arrival times
   * Requirement 5.5: When no results match filter criteria, inform the user and suggest alternative filters
   */
  filterResults(rides: NormalizedRide[], filters: FilterOptions): NormalizedRide[] {
    if (!rides || rides.length === 0) {
      logger.warn('No rides provided for filtering');
      return [];
    }

    if (!filters || Object.keys(filters).length === 0) {
      logger.info('No filters provided, returning all rides');
      return [...rides];
    }

    logger.info('Filtering results', { filters, rideCount: rides.length });

    try {
      let filteredRides = [...rides];

      // Filter by vehicle types
      if (filters.vehicleTypes && filters.vehicleTypes.length > 0) {
        const originalCount = filteredRides.length;
        filteredRides = filteredRides.filter(ride => 
          filters.vehicleTypes!.includes(ride.vehicleType)
        );
        logger.debug('Applied vehicle type filter', {
          allowedTypes: filters.vehicleTypes,
          beforeCount: originalCount,
          afterCount: filteredRides.length
        });
      }

      // Filter by price range
      if (filters.priceRange) {
        const originalCount = filteredRides.length;
        filteredRides = filteredRides.filter(ride => {
          const { min, max } = filters.priceRange!;
          return ride.price >= min && ride.price <= max;
        });
        logger.debug('Applied price range filter', {
          priceRange: filters.priceRange,
          beforeCount: originalCount,
          afterCount: filteredRides.length
        });
      }

      // Filter by maximum wait time
      if (filters.maxWaitTime && filters.maxWaitTime > 0) {
        const originalCount = filteredRides.length;
        filteredRides = filteredRides.filter(ride => 
          ride.estimatedArrival <= filters.maxWaitTime!
        );
        logger.debug('Applied max wait time filter', {
          maxWaitTime: filters.maxWaitTime,
          beforeCount: originalCount,
          afterCount: filteredRides.length
        });
      }

      // Filter by preferred providers
      if (filters.providers && filters.providers.length > 0) {
        const originalCount = filteredRides.length;
        filteredRides = filteredRides.filter(ride => 
          filters.providers!.includes(ride.provider)
        );
        logger.debug('Applied provider filter', {
          allowedProviders: filters.providers,
          beforeCount: originalCount,
          afterCount: filteredRides.length
        });
      }

      // Log filtering results
      if (filteredRides.length === 0 && rides.length > 0) {
        logger.warn('No rides match the specified filters', {
          originalCount: rides.length,
          appliedFilters: filters
        });
      } else {
        logger.info('Filtering completed', {
          originalCount: rides.length,
          filteredCount: filteredRides.length,
          filtersApplied: Object.keys(filters).length
        });
      }

      return filteredRides;

    } catch (error) {
      logger.error('Error during filtering, returning original rides', {
        filters,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      return [...rides];
    }
  }

  /**
   * Calculate savings information
   * Requirement 5.4: Calculate and display savings compared to the most expensive option
   */
  calculateSavings(rides: NormalizedRide[]): SavingsInfo {
    if (!rides || rides.length === 0) {
      throw new Error('Cannot calculate savings for empty ride list');
    }

    logger.info('Calculating savings information', { rideCount: rides.length });

    try {
      // Find cheapest and most expensive options
      let cheapest = rides[0];
      let mostExpensive = rides[0];

      for (const ride of rides) {
        if (ride.price < cheapest.price) {
          cheapest = ride;
        }
        if (ride.price > mostExpensive.price) {
          mostExpensive = ride;
        }
      }

      // Calculate savings
      const totalSavings = mostExpensive.price - cheapest.price;
      const percentageSavings = mostExpensive.price > 0 
        ? Math.round((totalSavings / mostExpensive.price) * 100 * 100) / 100 // Round to 2 decimal places
        : 0;

      // Update savings field for each ride (savings compared to most expensive)
      const ridesWithSavings = rides.map(ride => ({
        ...ride,
        savings: Math.round((mostExpensive.price - ride.price) * 100) / 100
      }));

      const savingsInfo: SavingsInfo = {
        totalSavings: Math.round(totalSavings * 100) / 100,
        percentageSavings,
        cheapestOption: { ...cheapest, savings: totalSavings },
        mostExpensiveOption: { ...mostExpensive, savings: 0 }
      };

      logger.info('Savings calculation completed', {
        totalSavings: savingsInfo.totalSavings,
        percentageSavings: savingsInfo.percentageSavings,
        cheapestProvider: cheapest.provider,
        mostExpensiveProvider: mostExpensive.provider,
        priceRange: `${cheapest.price} - ${mostExpensive.price}`
      });

      return savingsInfo;

    } catch (error) {
      logger.error('Error calculating savings', {
        error: error instanceof Error ? error.message : 'Unknown error',
        rideCount: rides.length
      });
      throw error;
    }
  }

  /**
   * Update comparison engine configuration
   */
  updateConfig(newConfig: Partial<ComparisonConfig>): void {
    this.config = { ...this.config, ...newConfig };
    logger.info('ComparisonEngine configuration updated', { config: this.config });
  }

  /**
   * Get current configuration
   */
  getConfig(): ComparisonConfig {
    return { ...this.config };
  }

  /**
   * Validate normalized ride data
   */
  private validateNormalizedRide(ride: NormalizedRide): boolean {
    // Basic validation checks
    if (!ride.provider || ride.provider.trim().length === 0) return false;
    if (!ride.vehicleType) return false;
    if (ride.price < 0) return false;
    if (!ride.currency || ride.currency.length !== 3) return false;
    if (ride.estimatedArrival <= 0) return false;
    if (ride.confidence < 0 || ride.confidence > 1) return false;
    if (!ride.deepLink) return false;
    if (!ride.originalResponse) return false;

    return true;
  }

  /**
   * Health check for comparison engine
   */
  async healthCheck(): Promise<{ status: string; config: ComparisonConfig }> {
    return {
      status: 'healthy',
      config: this.config
    };
  }

  /**
   * Sort rides by price (ascending - cheapest first)
   */
  private sortByPrice(rides: NormalizedRide[]): NormalizedRide[] {
    return rides.sort((a, b) => {
      // Primary sort: price (ascending)
      if (a.price !== b.price) {
        return a.price - b.price;
      }
      // Secondary sort: confidence (descending) for same price
      return b.confidence - a.confidence;
    });
  }

  /**
   * Sort rides by estimated arrival time (ascending - fastest first)
   */
  private sortByTime(rides: NormalizedRide[]): NormalizedRide[] {
    return rides.sort((a, b) => {
      // Primary sort: arrival time (ascending)
      if (a.estimatedArrival !== b.estimatedArrival) {
        return a.estimatedArrival - b.estimatedArrival;
      }
      // Secondary sort: price (ascending) for same arrival time
      return a.price - b.price;
    });
  }

  /**
   * Sort rides by confidence/rating (descending - highest confidence first)
   */
  private sortByRating(rides: NormalizedRide[]): NormalizedRide[] {
    return rides.sort((a, b) => {
      // Primary sort: confidence (descending)
      if (a.confidence !== b.confidence) {
        return b.confidence - a.confidence;
      }
      // Secondary sort: price (ascending) for same confidence
      return a.price - b.price;
    });
  }

  /**
   * Sort rides by provider preference
   * Note: This is a basic implementation. In a real system, this would use
   * user preferences to determine provider priority order.
   */
  private sortByProviderPreference(rides: NormalizedRide[]): NormalizedRide[] {
    // Default provider preference order (can be made configurable)
    const providerPriority: { [key: string]: number } = {
      'uber': 1,
      'ola': 2,
      'rapido': 3
    };

    return rides.sort((a, b) => {
      const priorityA = providerPriority[a.provider.toLowerCase()] || 999;
      const priorityB = providerPriority[b.provider.toLowerCase()] || 999;
      
      // Primary sort: provider preference
      if (priorityA !== priorityB) {
        return priorityA - priorityB;
      }
      // Secondary sort: price (ascending) for same provider priority
      return a.price - b.price;
    });
  }
}