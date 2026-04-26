import { logger } from '../utils/logger';
import { VehicleType, Location } from '../types';

/**
 * Deep-link validation result
 */
export interface DeepLinkValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  sanitizedLink?: string;
  fallbackRequired: boolean;
  fallbackType?: 'app_store' | 'web_redirect' | 'manual_instructions';
}

/**
 * Fallback instructions for manual booking
 */
export interface FallbackInstructions {
  provider: string;
  vehicleType: string;
  instructions: string[];
  contactInfo: {
    phone?: string;
    website?: string;
    appStoreUrl?: string;
    playStoreUrl?: string;
  };
  estimatedBookingTime: string;
}

/**
 * Provider app store URLs and contact information
 */
interface ProviderInfo {
  name: string;
  appStoreUrl: string;
  playStoreUrl: string;
  websiteUrl: string;
  phoneNumber?: string;
  deepLinkScheme: string;
  webFallbackUrl: string;
}

/**
 * Service for validating deep-links and providing fallback mechanisms
 * Requirements 7.5: Handle deep-link generation failures with fallback instructions
 */
export class DeepLinkValidationService {
  private readonly providerInfo: Map<string, ProviderInfo>;
  private readonly MAX_URL_LENGTH = 2048;
  private readonly REQUIRED_PARAMS = ['pickup_latitude', 'pickup_longitude', 'dropoff_latitude', 'dropoff_longitude'];

  constructor() {
    this.providerInfo = new Map();
    this.initializeProviderInfo();
    logger.info('DeepLinkValidationService initialized');
  }

  /**
   * Validate a deep-link and determine if fallback is needed
   * Requirements 7.1, 7.2: Deep-link generation and validation
   */
  async validateDeepLink(
    deepLink: string,
    provider: string,
    vehicleType: VehicleType,
    pickupLocation: Location,
    destination: Location
  ): Promise<DeepLinkValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    let sanitizedLink = deepLink;
    let fallbackRequired = false;
    let fallbackType: 'app_store' | 'web_redirect' | 'manual_instructions' | undefined;

    try {
      logger.debug('Validating deep-link', { provider, vehicleType, deepLink: deepLink.substring(0, 100) });

      // Basic URL validation
      if (!deepLink || typeof deepLink !== 'string') {
        errors.push('Deep-link is required and must be a string');
        fallbackRequired = true;
        fallbackType = 'manual_instructions';
      } else {
        // Check URL length
        if (deepLink.length > this.MAX_URL_LENGTH) {
          errors.push(`Deep-link exceeds maximum length of ${this.MAX_URL_LENGTH} characters`);
          fallbackRequired = true;
          fallbackType = 'web_redirect';
        }

        // Validate URL format
        try {
          const url = new URL(deepLink);
          
          // Check if it's a valid deep-link scheme
          const providerInfo = this.providerInfo.get(provider.toLowerCase());
          if (providerInfo) {
            if (!deepLink.startsWith(providerInfo.deepLinkScheme) && !deepLink.startsWith('https://')) {
              warnings.push('Deep-link does not use expected scheme for provider');
            }
          }

          // Validate required parameters
          const missingParams = this.validateRequiredParameters(url, pickupLocation, destination);
          if (missingParams.length > 0) {
            errors.push(`Missing required parameters: ${missingParams.join(', ')}`);
            fallbackRequired = true;
            fallbackType = 'web_redirect';
          }

          // Sanitize the URL (remove potentially harmful parameters)
          sanitizedLink = this.sanitizeDeepLink(url);

        } catch (urlError) {
          errors.push('Invalid URL format');
          fallbackRequired = true;
          fallbackType = 'manual_instructions';
        }
      }

      // Provider-specific validation
      const providerValidation = this.validateProviderSpecific(deepLink, provider, vehicleType);
      errors.push(...providerValidation.errors);
      warnings.push(...providerValidation.warnings);

      if (providerValidation.fallbackRequired) {
        fallbackRequired = true;
        fallbackType = providerValidation.fallbackType || 'app_store';
      }

      // Determine final fallback type if needed
      if (fallbackRequired && !fallbackType) {
        fallbackType = 'app_store';
      }

      const result: DeepLinkValidationResult = {
        isValid: errors.length === 0,
        errors,
        warnings,
        sanitizedLink: errors.length === 0 ? sanitizedLink : undefined,
        fallbackRequired,
        fallbackType
      };

      logger.debug('Deep-link validation completed', {
        provider,
        vehicleType,
        isValid: result.isValid,
        fallbackRequired: result.fallbackRequired,
        fallbackType: result.fallbackType,
        errorCount: errors.length,
        warningCount: warnings.length
      });

      return result;

    } catch (error) {
      logger.error('Deep-link validation failed', {
        provider,
        vehicleType,
        error: error instanceof Error ? error.message : 'Unknown error'
      });

      return {
        isValid: false,
        errors: ['Deep-link validation process failed'],
        warnings: [],
        fallbackRequired: true,
        fallbackType: 'manual_instructions'
      };
    }
  }

  /**
   * Generate fallback instructions for manual booking
   * Requirements 7.5: Provide manual booking instructions with provider contact information
   */
  generateFallbackInstructions(
    provider: string,
    vehicleType: VehicleType,
    pickupLocation: Location,
    destination: Location,
    fallbackType: 'app_store' | 'web_redirect' | 'manual_instructions'
  ): FallbackInstructions {
    const providerInfo = this.providerInfo.get(provider.toLowerCase());
    const providerName = providerInfo?.name || provider;

    let instructions: string[] = [];
    let contactInfo: FallbackInstructions['contactInfo'] = {};
    let estimatedBookingTime = '2-3 minutes';

    switch (fallbackType) {
      case 'app_store':
        instructions = [
          `The ${providerName} app is not installed on your device.`,
          `Please install the ${providerName} app from your device's app store.`,
          `Once installed, open the app and book your ride manually.`,
          `Set pickup location: ${pickupLocation.address}`,
          `Set destination: ${destination.address}`,
          `Select vehicle type: ${this.getVehicleTypeDisplayName(vehicleType)}`
        ];
        contactInfo = {
          appStoreUrl: providerInfo?.appStoreUrl,
          playStoreUrl: providerInfo?.playStoreUrl,
          website: providerInfo?.websiteUrl
        };
        estimatedBookingTime = '3-5 minutes';
        break;

      case 'web_redirect':
        instructions = [
          `Unable to open the ${providerName} app directly.`,
          `You can book your ride through the ${providerName} website.`,
          `Visit the website link provided below.`,
          `Enter pickup location: ${pickupLocation.address}`,
          `Enter destination: ${destination.address}`,
          `Select vehicle type: ${this.getVehicleTypeDisplayName(vehicleType)}`
        ];
        contactInfo = {
          website: providerInfo?.webFallbackUrl || providerInfo?.websiteUrl,
          phone: providerInfo?.phoneNumber
        };
        estimatedBookingTime = '2-4 minutes';
        break;

      case 'manual_instructions':
      default:
        instructions = [
          `Automatic booking is currently unavailable for ${providerName}.`,
          `Please book your ride manually using one of the following methods:`,
          `1. Call ${providerName} directly using the phone number below`,
          `2. Visit the ${providerName} website or app`,
          `3. Use the ${providerName} mobile app if installed`,
          '',
          'Booking details:',
          `• Pickup: ${pickupLocation.address}`,
          `• Destination: ${destination.address}`,
          `• Vehicle type: ${this.getVehicleTypeDisplayName(vehicleType)}`,
          `• Estimated fare: Contact ${providerName} for current pricing`
        ];
        contactInfo = {
          phone: providerInfo?.phoneNumber,
          website: providerInfo?.websiteUrl,
          appStoreUrl: providerInfo?.appStoreUrl,
          playStoreUrl: providerInfo?.playStoreUrl
        };
        estimatedBookingTime = '3-7 minutes';
        break;
    }

    return {
      provider: providerName,
      vehicleType: this.getVehicleTypeDisplayName(vehicleType),
      instructions,
      contactInfo,
      estimatedBookingTime
    };
  }

  /**
   * Check if deep-link is likely to work on current platform
   */
  isPlatformSupported(deepLink: string, userAgent?: string): boolean {
    try {
      if (!userAgent) return true; // Assume supported if no user agent

      const isDeepLink = !deepLink.startsWith('http');
      const isMobile = /mobile|android|iphone|ipad/i.test(userAgent);
      
      // Deep-links work best on mobile platforms
      if (isDeepLink && !isMobile) {
        return false;
      }

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Validate required parameters in deep-link
   */
  private validateRequiredParameters(url: URL, pickupLocation: Location, destination: Location): string[] {
    const missingParams: string[] = [];
    const params = url.searchParams;

    // Check for pickup coordinates
    if (!params.get('pickup_latitude') && !params.get('start_latitude')) {
      missingParams.push('pickup_latitude');
    }
    if (!params.get('pickup_longitude') && !params.get('start_longitude')) {
      missingParams.push('pickup_longitude');
    }

    // Check for destination coordinates
    if (!params.get('dropoff_latitude') && !params.get('end_latitude')) {
      missingParams.push('dropoff_latitude');
    }
    if (!params.get('dropoff_longitude') && !params.get('end_longitude')) {
      missingParams.push('dropoff_longitude');
    }

    // Validate coordinate values
    const pickupLat = params.get('pickup_latitude') || params.get('start_latitude');
    const pickupLng = params.get('pickup_longitude') || params.get('start_longitude');
    const dropoffLat = params.get('dropoff_latitude') || params.get('end_latitude');
    const dropoffLng = params.get('dropoff_longitude') || params.get('end_longitude');

    if (pickupLat && (isNaN(Number(pickupLat)) || Math.abs(Number(pickupLat)) > 90)) {
      missingParams.push('valid pickup_latitude');
    }
    if (pickupLng && (isNaN(Number(pickupLng)) || Math.abs(Number(pickupLng)) > 180)) {
      missingParams.push('valid pickup_longitude');
    }
    if (dropoffLat && (isNaN(Number(dropoffLat)) || Math.abs(Number(dropoffLat)) > 90)) {
      missingParams.push('valid dropoff_latitude');
    }
    if (dropoffLng && (isNaN(Number(dropoffLng)) || Math.abs(Number(dropoffLng)) > 180)) {
      missingParams.push('valid dropoff_longitude');
    }

    return missingParams;
  }

  /**
   * Provider-specific validation
   */
  private validateProviderSpecific(
    deepLink: string,
    provider: string,
    vehicleType: VehicleType
  ): { errors: string[]; warnings: string[]; fallbackRequired: boolean; fallbackType?: 'app_store' | 'web_redirect' } {
    const errors: string[] = [];
    const warnings: string[] = [];
    let fallbackRequired = false;
    let fallbackType: 'app_store' | 'web_redirect' | undefined;

    const providerInfo = this.providerInfo.get(provider.toLowerCase());
    if (!providerInfo) {
      warnings.push(`Unknown provider: ${provider}`);
      return { errors, warnings, fallbackRequired };
    }

    try {
      switch (provider.toLowerCase()) {
        case 'uber':
          if (!deepLink.includes('uber://') && !deepLink.includes('m.uber.com')) {
            errors.push('Invalid Uber deep-link format');
            fallbackRequired = true;
            fallbackType = 'web_redirect';
          }
          break;

        case 'ola':
          if (!deepLink.includes('olacabs://') && !deepLink.includes('book.olacabs.com')) {
            errors.push('Invalid Ola deep-link format');
            fallbackRequired = true;
            fallbackType = 'web_redirect';
          }
          break;

        case 'rapido':
          if (!deepLink.includes('rapido://') && !deepLink.includes('rapido.bike')) {
            errors.push('Invalid Rapido deep-link format');
            fallbackRequired = true;
            fallbackType = 'web_redirect';
          }
          break;

        default:
          warnings.push(`No specific validation rules for provider: ${provider}`);
      }
    } catch (error) {
      errors.push(`Provider validation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      fallbackRequired = true;
      fallbackType = 'app_store';
    }

    return { errors, warnings, fallbackRequired, fallbackType };
  }

  /**
   * Sanitize deep-link by removing potentially harmful parameters
   */
  private sanitizeDeepLink(url: URL): string {
    // Remove potentially harmful or unnecessary parameters
    const paramsToRemove = ['script', 'javascript', 'eval', 'onload', 'onerror'];
    
    paramsToRemove.forEach(param => {
      url.searchParams.delete(param);
    });

    return url.toString();
  }

  /**
   * Get display name for vehicle type
   */
  private getVehicleTypeDisplayName(vehicleType: VehicleType): string {
    switch (vehicleType) {
      case VehicleType.ECONOMY:
        return 'Economy';
      case VehicleType.PREMIUM:
        return 'Premium';
      case VehicleType.SUV:
        return 'SUV';
      case VehicleType.LUXURY:
        return 'Luxury';
      case VehicleType.BIKE:
        return 'Bike';
      case VehicleType.AUTO:
        return 'Auto Rickshaw';
      default:
        return String(vehicleType);
    }
  }

  /**
   * Initialize provider information
   */
  private initializeProviderInfo(): void {
    // Uber
    this.providerInfo.set('uber', {
      name: 'Uber',
      appStoreUrl: 'https://apps.apple.com/app/uber/id368677368',
      playStoreUrl: 'https://play.google.com/store/apps/details?id=com.ubercab',
      websiteUrl: 'https://www.uber.com',
      phoneNumber: '+1-800-664-1378',
      deepLinkScheme: 'uber://',
      webFallbackUrl: 'https://m.uber.com/ul/'
    });

    // Ola
    this.providerInfo.set('ola', {
      name: 'Ola',
      appStoreUrl: 'https://apps.apple.com/app/ola-cabs/id539179365',
      playStoreUrl: 'https://play.google.com/store/apps/details?id=com.olacabs.customer',
      websiteUrl: 'https://www.olacabs.com',
      phoneNumber: '+91-33-4040-7777',
      deepLinkScheme: 'olacabs://',
      webFallbackUrl: 'https://book.olacabs.com'
    });

    // Rapido
    this.providerInfo.set('rapido', {
      name: 'Rapido',
      appStoreUrl: 'https://apps.apple.com/app/rapido-bike-taxi-app/id1067122259',
      playStoreUrl: 'https://play.google.com/store/apps/details?id=com.rapido.passenger',
      websiteUrl: 'https://rapido.bike',
      phoneNumber: '+91-80-4718-2233',
      deepLinkScheme: 'rapido://',
      webFallbackUrl: 'https://rapido.bike/book'
    });

    logger.info('Provider information initialized', {
      providers: Array.from(this.providerInfo.keys())
    });
  }

  /**
   * Health check for the service
   */
  async healthCheck(): Promise<{ status: string; providersConfigured: number }> {
    return {
      status: 'healthy',
      providersConfigured: this.providerInfo.size
    };
  }
}