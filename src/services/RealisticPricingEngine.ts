import { RideRequest, NormalizedRide, VehicleType, FareDetails, ProviderResponse } from '../types';
import { logger } from '../utils/logger';

/**
 * Realistic Pricing Engine
 * Calculates fare estimates based on distance, time, and provider-specific pricing models
 * This is for demo/MVP purposes - uses realistic algorithms without actual API calls
 */

interface PricingModel {
  baseFare: number;
  perKmRate: number;
  perMinuteRate: number;
  minimumFare: number;
  bookingFee: number;
  surgeMultiplier: number;
}

interface ProviderPricingConfig {
  uber: PricingModel;
  ola: PricingModel;
  rapido: PricingModel;
}

export class RealisticPricingEngine {
  private static instance: RealisticPricingEngine;

  // Realistic pricing models based on Indian market rates (in INR)
  private readonly pricingConfig: ProviderPricingConfig = {
    uber: {
      baseFare: 50,
      perKmRate: 12,
      perMinuteRate: 2,
      minimumFare: 80,
      bookingFee: 10,
      surgeMultiplier: 1.0
    },
    ola: {
      baseFare: 45,
      perKmRate: 11,
      perMinuteRate: 1.8,
      minimumFare: 75,
      bookingFee: 8,
      surgeMultiplier: 1.0
    },
    rapido: {
      baseFare: 25,
      perKmRate: 8,
      perMinuteRate: 1.5,
      minimumFare: 50,
      bookingFee: 5,
      surgeMultiplier: 1.0
    }
  };

  private constructor() {}

  static getInstance(): RealisticPricingEngine {
    if (!RealisticPricingEngine.instance) {
      RealisticPricingEngine.instance = new RealisticPricingEngine();
    }
    return RealisticPricingEngine.instance;
  }

  /**
   * Calculate distance between two coordinates using Haversine formula
   * Returns distance in kilometers
   */
  private calculateDistance(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    const R = 6371; // Earth's radius in km
    const dLat = this.toRadians(lat2 - lat1);
    const dLon = this.toRadians(lon2 - lon1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRadians(lat1)) *
        Math.cos(this.toRadians(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const distance = R * c;

    return Math.round(distance * 100) / 100; // Round to 2 decimal places
  }

  private toRadians(degrees: number): number {
    return degrees * (Math.PI / 180);
  }

  /**
   * Estimate travel time based on distance
   * Assumes average speed of 25 km/h in city traffic
   * Returns time in seconds
   */
  private estimateTravelTime(distanceKm: number): number {
    const averageSpeedKmh = 25;
    const timeHours = distanceKm / averageSpeedKmh;
    const timeSeconds = timeHours * 3600;
    return Math.round(timeSeconds);
  }

  /**
   * Calculate surge multiplier based on time of day
   * Peak hours: 8-10 AM, 5-8 PM on weekdays
   */
  private calculateSurgeMultiplier(): number {
    const now = new Date();
    const hour = now.getHours();
    const day = now.getDay(); // 0 = Sunday, 6 = Saturday

    // Weekend - slight surge
    if (day === 0 || day === 6) {
      return 1.1 + Math.random() * 0.2; // 1.1 - 1.3x
    }

    // Weekday peak hours
    if ((hour >= 8 && hour < 10) || (hour >= 17 && hour < 20)) {
      return 1.3 + Math.random() * 0.5; // 1.3 - 1.8x
    }

    // Late night (11 PM - 5 AM)
    if (hour >= 23 || hour < 5) {
      return 1.2 + Math.random() * 0.3; // 1.2 - 1.5x
    }

    // Normal hours
    return 1.0 + Math.random() * 0.1; // 1.0 - 1.1x
  }

  /**
   * Calculate fare for a specific provider
   */
  private calculateProviderFare(
    provider: keyof ProviderPricingConfig,
    distanceKm: number,
    timeMinutes: number,
    surgeMultiplier: number
  ): FareDetails {
    const model = this.pricingConfig[provider];

    // Calculate base components
    const baseFare = model.baseFare;
    const distanceFare = distanceKm * model.perKmRate;
    const timeFare = timeMinutes * model.perMinuteRate;
    const bookingFee = model.bookingFee;

    // Calculate subtotal before surge
    const subtotal = baseFare + distanceFare + timeFare + bookingFee;

    // Apply surge multiplier
    const totalWithSurge = subtotal * surgeMultiplier;

    // Ensure minimum fare
    const finalTotal = Math.max(totalWithSurge, model.minimumFare);

    // Add some randomness for realism (±5%)
    const randomFactor = 0.95 + Math.random() * 0.1;
    const finalPrice = Math.round(finalTotal * randomFactor);

    return {
      baseFare: Math.round(baseFare),
      currency: 'INR',
      surgeMultiplier: Math.round(surgeMultiplier * 100) / 100,
      totalEstimate: finalPrice,
      fareBreakdown: [
        {
          type: 'base_fare',
          amount: Math.round(baseFare),
          description: 'Base fare'
        },
        {
          type: 'distance',
          amount: Math.round(distanceFare),
          description: `Distance (${distanceKm.toFixed(1)} km)`
        },
        {
          type: 'time',
          amount: Math.round(timeFare),
          description: `Time (${Math.round(timeMinutes)} min)`
        },
        {
          type: 'booking_fee',
          amount: bookingFee,
          description: 'Booking fee'
        },
        ...(surgeMultiplier > 1.1
          ? [
              {
                type: 'surge',
                amount: Math.round(finalTotal - subtotal),
                description: `Surge pricing (${surgeMultiplier.toFixed(1)}x)`
              }
            ]
          : [])
      ]
    };
  }

  /**
   * Generate realistic ride options for all providers
   */
  async generateRideOptions(request: RideRequest): Promise<NormalizedRide[]> {
    try {
      logger.info('Generating realistic ride options', { requestId: request.requestId });

      // Calculate distance and time
      const distanceKm = this.calculateDistance(
        request.pickupLocation.latitude,
        request.pickupLocation.longitude,
        request.destination.latitude,
        request.destination.longitude
      );

      const travelTimeSeconds = this.estimateTravelTime(distanceKm);
      const travelTimeMinutes = travelTimeSeconds / 60;

      // Calculate surge multiplier (same for all providers at this moment)
      const surgeMultiplier = this.calculateSurgeMultiplier();

      // Generate options for each provider
      const providers: Array<keyof ProviderPricingConfig> = ['uber', 'ola', 'rapido'];
      const rideOptions: NormalizedRide[] = [];

      for (const provider of providers) {
        const fareDetails = this.calculateProviderFare(
          provider,
          distanceKm,
          travelTimeMinutes,
          surgeMultiplier
        );

        // Estimated arrival time (2-8 minutes)
        const estimatedArrival = Math.round(120 + Math.random() * 360);

        // Create mock ProviderResponse
        const mockResponse: ProviderResponse = {
          provider: provider.charAt(0).toUpperCase() + provider.slice(1),
          requestId: request.requestId,
          success: true,
          timestamp: new Date(),
          responseTime: Math.round(Math.random() * 1000) + 500
        };

        const rideOption: NormalizedRide = {
          provider: provider.charAt(0).toUpperCase() + provider.slice(1),
          vehicleType: request.vehicleType || VehicleType.ECONOMY,
          price: fareDetails.totalEstimate,
          currency: 'INR',
          estimatedArrival,
          confidence: 0.95,
          deepLink: this.generateDeepLink(provider, request),
          originalResponse: mockResponse
        };

        rideOptions.push(rideOption);
      }

      // Sort by price (cheapest first)
      rideOptions.sort((a, b) => a.price - b.price);

      // Calculate savings for each option
      const maxPrice = Math.max(...rideOptions.map(opt => opt.price));
      rideOptions.forEach(option => {
        option.savings = maxPrice - option.price;
      });

      logger.info('Generated realistic ride options', {
        requestId: request.requestId,
        distance: distanceKm,
        travelTime: Math.round(travelTimeMinutes),
        surge: surgeMultiplier,
        optionsCount: rideOptions.length
      });

      return rideOptions;
    } catch (error) {
      logger.error('Failed to generate realistic ride options', {
        requestId: request.requestId,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
      throw error;
    }
  }

  /**
   * Generate provider-specific deep links
   */
  private generateDeepLink(
    provider: keyof ProviderPricingConfig,
    request: RideRequest
  ): string {
    const { pickupLocation, destination } = request;

    switch (provider) {
      case 'uber':
        return `uber://?action=setPickup&pickup[latitude]=${pickupLocation.latitude}&pickup[longitude]=${pickupLocation.longitude}&dropoff[latitude]=${destination.latitude}&dropoff[longitude]=${destination.longitude}`;

      case 'ola':
        return `olacabs://app/launch?lat=${pickupLocation.latitude}&lng=${pickupLocation.longitude}&drop_lat=${destination.latitude}&drop_lng=${destination.longitude}`;

      case 'rapido':
        return `rapido://ride?pickup_lat=${pickupLocation.latitude}&pickup_lng=${pickupLocation.longitude}&drop_lat=${destination.latitude}&drop_lng=${destination.longitude}`;

      default:
        return '#';
    }
  }

  /**
   * Generate realistic provider ratings
   */
  private generateProviderRating(provider: keyof ProviderPricingConfig): number {
    const baseRatings = {
      uber: 4.5,
      ola: 4.3,
      rapido: 4.4
    };

    const base = baseRatings[provider];
    const variation = (Math.random() - 0.5) * 0.4; // ±0.2
    return Math.round((base + variation) * 10) / 10;
  }
}
