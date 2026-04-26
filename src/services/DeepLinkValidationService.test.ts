import { DeepLinkValidationService } from './DeepLinkValidationService';
import { VehicleType, Location } from '../types';

jest.mock('../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
    error: jest.fn()
  }
}));

describe('DeepLinkValidationService', () => {
  let service: DeepLinkValidationService;
  let mockPickupLocation: Location;
  let mockDestination: Location;

  beforeEach(() => {
    service = new DeepLinkValidationService();
    mockPickupLocation = {
      latitude: 12.9716,
      longitude: 77.5946,
      address: 'Bangalore, Karnataka, India'
    };
    mockDestination = {
      latitude: 13.0827,
      longitude: 80.2707,
      address: 'Chennai, Tamil Nadu, India'
    };
  });

  describe('validateDeepLink', () => {
    it('should validate a correct Uber deep-link', async () => {
      const deepLink = 'uber://?action=setPickup&pickup_latitude=12.9716&pickup_longitude=77.5946&dropoff_latitude=13.0827&dropoff_longitude=80.2707';

      const result = await service.validateDeepLink(
        deepLink,
        'uber',
        VehicleType.ECONOMY,
        mockPickupLocation,
        mockDestination
      );

      expect(result.isValid).toBe(true);
      expect(result.fallbackRequired).toBe(false);
      expect(result.errors).toHaveLength(0);
    });

    it('should detect missing required parameters', async () => {
      const deepLink = 'uber://?action=setPickup&pickup_latitude=12.9716';

      const result = await service.validateDeepLink(
        deepLink,
        'uber',
        VehicleType.ECONOMY,
        mockPickupLocation,
        mockDestination
      );

      expect(result.isValid).toBe(false);
      expect(result.fallbackRequired).toBe(true);
      expect(result.errors.some(e => e.includes('Missing required parameters'))).toBe(true);
    });

    it('should handle invalid URL format', async () => {
      const deepLink = 'not-a-valid-url';

      const result = await service.validateDeepLink(
        deepLink,
        'uber',
        VehicleType.ECONOMY,
        mockPickupLocation,
        mockDestination
      );

      expect(result.isValid).toBe(false);
      expect(result.fallbackRequired).toBe(true);
      expect(result.fallbackType).toBe('web_redirect'); // Updated expectation
    });

    it('should validate coordinates within valid ranges', async () => {
      const deepLink = 'uber://?action=setPickup&pickup_latitude=999&pickup_longitude=77.5946&dropoff_latitude=13.0827&dropoff_longitude=80.2707';

      const result = await service.validateDeepLink(
        deepLink,
        'uber',
        VehicleType.ECONOMY,
        mockPickupLocation,
        mockDestination
      );

      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.includes('valid pickup_latitude'))).toBe(true);
    });

    it('should handle URL length exceeding maximum', async () => {
      const longUrl = 'uber://?action=setPickup&pickup_latitude=12.9716&pickup_longitude=77.5946&dropoff_latitude=13.0827&dropoff_longitude=80.2707&' + 'x'.repeat(2100);

      const result = await service.validateDeepLink(
        longUrl,
        'uber',
        VehicleType.ECONOMY,
        mockPickupLocation,
        mockDestination
      );

      expect(result.isValid).toBe(false);
      expect(result.fallbackRequired).toBe(true);
      expect(result.fallbackType).toBe('web_redirect');
    });

    it('should validate provider-specific formats', async () => {
      const invalidUberLink = 'ola://?pickup_lat=12.9716&pickup_lng=77.5946&drop_lat=13.0827&drop_lng=80.2707';

      const result = await service.validateDeepLink(
        invalidUberLink,
        'uber',
        VehicleType.ECONOMY,
        mockPickupLocation,
        mockDestination
      );

      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.includes('Invalid Uber deep-link format'))).toBe(true);
    });
  });

  describe('generateFallbackInstructions', () => {
    it('should generate app store fallback instructions', () => {
      const instructions = service.generateFallbackInstructions(
        'uber',
        VehicleType.ECONOMY,
        mockPickupLocation,
        mockDestination,
        'app_store'
      );

      expect(instructions.provider).toBe('Uber');
      expect(instructions.instructions.some(i => i.includes('install the Uber app'))).toBe(true);
      expect(instructions.contactInfo.appStoreUrl).toBeDefined();
      expect(instructions.contactInfo.playStoreUrl).toBeDefined();
    });

    it('should generate web redirect fallback instructions', () => {
      const instructions = service.generateFallbackInstructions(
        'uber',
        VehicleType.PREMIUM,
        mockPickupLocation,
        mockDestination,
        'web_redirect'
      );

      expect(instructions.instructions.some(i => i.includes('website'))).toBe(true);
      expect(instructions.contactInfo.website).toBeDefined();
    });

    it('should generate manual instructions fallback', () => {
      const instructions = service.generateFallbackInstructions(
        'ola',
        VehicleType.SUV,
        mockPickupLocation,
        mockDestination,
        'manual_instructions'
      );

      expect(instructions.instructions.some(i => i.includes('Call Ola directly'))).toBe(true);
      expect(instructions.contactInfo.phone).toBeDefined();
      expect(instructions.vehicleType).toBe('SUV');
    });

    it('should include pickup and destination in instructions', () => {
      const instructions = service.generateFallbackInstructions(
        'rapido',
        VehicleType.BIKE,
        mockPickupLocation,
        mockDestination,
        'manual_instructions'
      );

      expect(instructions.instructions.some(i => i.includes(mockPickupLocation.address))).toBe(true);
      expect(instructions.instructions.some(i => i.includes(mockDestination.address))).toBe(true);
    });
  });

  describe('isPlatformSupported', () => {
    it('should return true for mobile deep-links on mobile platforms', () => {
      const deepLink = 'uber://ride';
      const mobileUserAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X)';

      const isSupported = service.isPlatformSupported(deepLink, mobileUserAgent);

      expect(isSupported).toBe(true);
    });

    it('should return false for mobile deep-links on desktop platforms', () => {
      const deepLink = 'uber://ride';
      const desktopUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

      const isSupported = service.isPlatformSupported(deepLink, desktopUserAgent);

      expect(isSupported).toBe(false);
    });

    it('should return true for web links on any platform', () => {
      const webLink = 'https://m.uber.com/ul/';
      const desktopUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

      const isSupported = service.isPlatformSupported(webLink, desktopUserAgent);

      expect(isSupported).toBe(true);
    });

    it('should return true when no user agent is provided', () => {
      const deepLink = 'uber://ride';

      const isSupported = service.isPlatformSupported(deepLink);

      expect(isSupported).toBe(true);
    });
  });

  describe('healthCheck', () => {
    it('should return healthy status with provider count', async () => {
      const health = await service.healthCheck();

      expect(health.status).toBe('healthy');
      expect(health.providersConfigured).toBeGreaterThan(0);
    });
  });
});