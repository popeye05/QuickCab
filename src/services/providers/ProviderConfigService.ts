import { ProviderConfig } from '../../types';
import { ProviderCredentials, RateLimitConfig, CircuitBreakerConfig } from './ProviderAdapter';

/**
 * Configuration for all supported providers
 */
export interface ProvidersConfig {
  uber: ProviderConfig;
  ola: ProviderConfig;
  rapido: ProviderConfig;
}

/**
 * Service for managing provider configurations and credentials
 */
export class ProviderConfigService {
  private static instance: ProviderConfigService;
  private configs: Map<string, ProviderConfig> = new Map();
  private credentials: Map<string, ProviderCredentials> = new Map();
  private rateLimitConfigs: Map<string, RateLimitConfig> = new Map();
  private circuitBreakerConfigs: Map<string, CircuitBreakerConfig> = new Map();

  private constructor() {
    this.initializeConfigs();
  }

  public static getInstance(): ProviderConfigService {
    if (!ProviderConfigService.instance) {
      ProviderConfigService.instance = new ProviderConfigService();
    }
    return ProviderConfigService.instance;
  }

  /**
   * Initialize default configurations for all providers
   */
  private initializeConfigs(): void {
    // Uber configuration
    this.configs.set('uber', {
      name: 'uber',
      baseUrl: process.env.UBER_API_BASE_URL || 'https://api.uber.com/v1.2',
      apiKey: process.env.UBER_API_KEY || '',
      timeout: 10000,
      retryAttempts: 3,
      enabled: process.env.UBER_ENABLED === 'true'
    });

    this.credentials.set('uber', {
      clientId: process.env.UBER_CLIENT_ID,
      clientSecret: process.env.UBER_CLIENT_SECRET,
      apiKey: process.env.UBER_API_KEY
    });

    this.rateLimitConfigs.set('uber', {
      requestsPerMinute: 100,
      requestsPerHour: 1000,
      burstLimit: 10
    });

    this.circuitBreakerConfigs.set('uber', {
      failureThreshold: 5,
      resetTimeout: 60000, // 1 minute
      monitoringPeriod: 10000 // 10 seconds
    });

    // Ola configuration
    this.configs.set('ola', {
      name: 'ola',
      baseUrl: process.env.OLA_API_BASE_URL || 'https://devapi.olacabs.com/v1',
      apiKey: process.env.OLA_API_KEY || '',
      timeout: 10000,
      retryAttempts: 3,
      enabled: process.env.OLA_ENABLED === 'true'
    });

    this.credentials.set('ola', {
      clientId: process.env.OLA_CLIENT_ID,
      clientSecret: process.env.OLA_CLIENT_SECRET,
      apiKey: process.env.OLA_API_KEY
    });

    this.rateLimitConfigs.set('ola', {
      requestsPerMinute: 60,
      requestsPerHour: 500,
      burstLimit: 8
    });

    this.circuitBreakerConfigs.set('ola', {
      failureThreshold: 5,
      resetTimeout: 60000,
      monitoringPeriod: 10000
    });

    // Rapido configuration
    this.configs.set('rapido', {
      name: 'rapido',
      baseUrl: process.env.RAPIDO_API_BASE_URL || 'https://api.rapido.bike/v1',
      apiKey: process.env.RAPIDO_API_KEY || '',
      timeout: 8000,
      retryAttempts: 2,
      enabled: process.env.RAPIDO_ENABLED === 'true'
    });

    this.credentials.set('rapido', {
      apiKey: process.env.RAPIDO_API_KEY
    });

    this.rateLimitConfigs.set('rapido', {
      requestsPerMinute: 50,
      requestsPerHour: 300,
      burstLimit: 5
    });

    this.circuitBreakerConfigs.set('rapido', {
      failureThreshold: 3,
      resetTimeout: 30000, // 30 seconds
      monitoringPeriod: 5000 // 5 seconds
    });
  }

  /**
   * Get provider configuration by name
   */
  getProviderConfig(providerName: string): ProviderConfig | undefined {
    return this.configs.get(providerName.toLowerCase());
  }

  /**
   * Get provider credentials by name
   */
  getProviderCredentials(providerName: string): ProviderCredentials | undefined {
    return this.credentials.get(providerName.toLowerCase());
  }

  /**
   * Get rate limit configuration by provider name
   */
  getRateLimitConfig(providerName: string): RateLimitConfig | undefined {
    return this.rateLimitConfigs.get(providerName.toLowerCase());
  }

  /**
   * Get circuit breaker configuration by provider name
   */
  getCircuitBreakerConfig(providerName: string): CircuitBreakerConfig | undefined {
    return this.circuitBreakerConfigs.get(providerName.toLowerCase());
  }

  /**
   * Get all enabled providers
   */
  getEnabledProviders(): string[] {
    return Array.from(this.configs.entries())
      .filter(([_, config]) => config.enabled)
      .map(([name, _]) => name);
  }

  /**
   * Check if a provider is enabled
   */
  isProviderEnabled(providerName: string): boolean {
    const config = this.getProviderConfig(providerName);
    return config?.enabled ?? false;
  }

  /**
   * Update provider configuration
   */
  updateProviderConfig(providerName: string, config: Partial<ProviderConfig>): void {
    const existingConfig = this.configs.get(providerName.toLowerCase());
    if (existingConfig) {
      this.configs.set(providerName.toLowerCase(), { ...existingConfig, ...config });
    }
  }

  /**
   * Update provider credentials
   */
  updateProviderCredentials(providerName: string, credentials: Partial<ProviderCredentials>): void {
    const existingCredentials = this.credentials.get(providerName.toLowerCase());
    if (existingCredentials) {
      this.credentials.set(providerName.toLowerCase(), { ...existingCredentials, ...credentials });
    }
  }

  /**
   * Get all provider configurations
   */
  getAllConfigs(): Map<string, ProviderConfig> {
    return new Map(this.configs);
  }

  /**
   * Validate provider configuration
   */
  validateProviderConfig(providerName: string): boolean {
    const config = this.getProviderConfig(providerName);
    const credentials = this.getProviderCredentials(providerName);

    if (!config || !credentials) {
      return false;
    }

    // Check required fields
    if (!config.baseUrl || !config.name) {
      return false;
    }

    // Check credentials based on provider
    switch (providerName.toLowerCase()) {
      case 'uber':
        return !!(credentials.clientId && credentials.clientSecret);
      case 'ola':
        return !!(credentials.clientId && credentials.clientSecret);
      case 'rapido':
        return !!credentials.apiKey;
      default:
        return false;
    }
  }
}