import { ProviderConfigService } from './ProviderConfigService';

describe('ProviderConfigService', () => {
  let configService: ProviderConfigService;

  beforeEach(() => {
    // Reset environment variables
    delete process.env.UBER_ENABLED;
    delete process.env.OLA_ENABLED;
    delete process.env.RAPIDO_ENABLED;
    delete process.env.UBER_API_KEY;
    delete process.env.OLA_API_KEY;
    delete process.env.RAPIDO_API_KEY;
    
    configService = ProviderConfigService.getInstance();
  });

  describe('Singleton Pattern', () => {
    it('should return the same instance', () => {
      const instance1 = ProviderConfigService.getInstance();
      const instance2 = ProviderConfigService.getInstance();
      expect(instance1).toBe(instance2);
    });
  });

  describe('Provider Configuration', () => {
    it('should get Uber configuration', () => {
      const config = configService.getProviderConfig('uber');
      expect(config).toBeDefined();
      expect(config?.name).toBe('uber');
      expect(config?.baseUrl).toContain('uber.com');
    });

    it('should get Ola configuration', () => {
      const config = configService.getProviderConfig('ola');
      expect(config).toBeDefined();
      expect(config?.name).toBe('ola');
      expect(config?.baseUrl).toContain('olacabs.com');
    });

    it('should get Rapido configuration', () => {
      const config = configService.getProviderConfig('rapido');
      expect(config).toBeDefined();
      expect(config?.name).toBe('rapido');
      expect(config?.baseUrl).toContain('rapido.bike');
    });

    it('should return undefined for unknown provider', () => {
      const config = configService.getProviderConfig('unknown');
      expect(config).toBeUndefined();
    });

    it('should be case insensitive', () => {
      const config1 = configService.getProviderConfig('UBER');
      const config2 = configService.getProviderConfig('uber');
      expect(config1).toEqual(config2);
    });
  });

  describe('Provider Credentials', () => {
    it('should get Uber credentials', () => {
      const credentials = configService.getProviderCredentials('uber');
      expect(credentials).toBeDefined();
      expect(credentials).toHaveProperty('clientId');
      expect(credentials).toHaveProperty('clientSecret');
      expect(credentials).toHaveProperty('apiKey');
    });

    it('should get Ola credentials', () => {
      const credentials = configService.getProviderCredentials('ola');
      expect(credentials).toBeDefined();
      expect(credentials).toHaveProperty('clientId');
      expect(credentials).toHaveProperty('clientSecret');
      expect(credentials).toHaveProperty('apiKey');
    });

    it('should get Rapido credentials', () => {
      const credentials = configService.getProviderCredentials('rapido');
      expect(credentials).toBeDefined();
      expect(credentials).toHaveProperty('apiKey');
    });
  });

  describe('Rate Limit Configuration', () => {
    it('should get rate limit config for all providers', () => {
      const uberConfig = configService.getRateLimitConfig('uber');
      const olaConfig = configService.getRateLimitConfig('ola');
      const rapidoConfig = configService.getRateLimitConfig('rapido');

      expect(uberConfig).toBeDefined();
      expect(uberConfig?.requestsPerMinute).toBeGreaterThan(0);
      expect(uberConfig?.burstLimit).toBeGreaterThan(0);

      expect(olaConfig).toBeDefined();
      expect(olaConfig?.requestsPerMinute).toBeGreaterThan(0);

      expect(rapidoConfig).toBeDefined();
      expect(rapidoConfig?.requestsPerMinute).toBeGreaterThan(0);
    });
  });

  describe('Circuit Breaker Configuration', () => {
    it('should get circuit breaker config for all providers', () => {
      const uberConfig = configService.getCircuitBreakerConfig('uber');
      const olaConfig = configService.getCircuitBreakerConfig('ola');
      const rapidoConfig = configService.getCircuitBreakerConfig('rapido');

      expect(uberConfig).toBeDefined();
      expect(uberConfig?.failureThreshold).toBeGreaterThan(0);
      expect(uberConfig?.resetTimeout).toBeGreaterThan(0);

      expect(olaConfig).toBeDefined();
      expect(rapidoConfig).toBeDefined();
    });
  });

  describe('Provider Status', () => {
    it('should check if provider is enabled', () => {
      // By default, providers should be disabled (no env vars set)
      expect(configService.isProviderEnabled('uber')).toBe(false);
      expect(configService.isProviderEnabled('ola')).toBe(false);
      expect(configService.isProviderEnabled('rapido')).toBe(false);
    });

    it('should return enabled providers', () => {
      const enabledProviders = configService.getEnabledProviders();
      expect(Array.isArray(enabledProviders)).toBe(true);
      // Should be empty by default since no env vars are set
      expect(enabledProviders.length).toBe(0);
    });
  });

  describe('Configuration Updates', () => {
    it('should update provider configuration', () => {
      const originalConfig = configService.getProviderConfig('uber');
      expect(originalConfig).toBeDefined();

      configService.updateProviderConfig('uber', { timeout: 15000 });
      
      const updatedConfig = configService.getProviderConfig('uber');
      expect(updatedConfig?.timeout).toBe(15000);
      expect(updatedConfig?.name).toBe(originalConfig?.name); // Other fields unchanged
    });

    it('should update provider credentials', () => {
      configService.updateProviderCredentials('uber', { apiKey: 'new-api-key' });
      
      const updatedCredentials = configService.getProviderCredentials('uber');
      expect(updatedCredentials?.apiKey).toBe('new-api-key');
    });
  });

  describe('Configuration Validation', () => {
    beforeEach(() => {
      // Set up valid credentials for testing
      configService.updateProviderCredentials('uber', {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret'
      });
      
      configService.updateProviderCredentials('ola', {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret'
      });
      
      configService.updateProviderCredentials('rapido', {
        apiKey: 'test-api-key'
      });
    });

    it('should validate Uber configuration', () => {
      const isValid = configService.validateProviderConfig('uber');
      expect(isValid).toBe(true);
    });

    it('should validate Ola configuration', () => {
      const isValid = configService.validateProviderConfig('ola');
      expect(isValid).toBe(true);
    });

    it('should validate Rapido configuration', () => {
      const isValid = configService.validateProviderConfig('rapido');
      expect(isValid).toBe(true);
    });

    it('should fail validation for missing credentials', () => {
      configService.updateProviderCredentials('uber', { clientId: undefined });
      const isValid = configService.validateProviderConfig('uber');
      expect(isValid).toBe(false);
    });

    it('should fail validation for unknown provider', () => {
      const isValid = configService.validateProviderConfig('unknown');
      expect(isValid).toBe(false);
    });
  });

  describe('Get All Configurations', () => {
    it('should return all configurations', () => {
      const allConfigs = configService.getAllConfigs();
      expect(allConfigs.size).toBe(3);
      expect(allConfigs.has('uber')).toBe(true);
      expect(allConfigs.has('ola')).toBe(true);
      expect(allConfigs.has('rapido')).toBe(true);
    });

    it('should return a copy of configurations', () => {
      const allConfigs = configService.getAllConfigs();
      const originalSize = allConfigs.size;
      
      // Modify the returned map
      allConfigs.set('test', {
        name: 'test',
        baseUrl: 'test',
        apiKey: 'test',
        timeout: 1000,
        retryAttempts: 1,
        enabled: false
      });
      
      // Original should be unchanged
      const newAllConfigs = configService.getAllConfigs();
      expect(newAllConfigs.size).toBe(originalSize);
      expect(newAllConfigs.has('test')).toBe(false);
    });
  });
});