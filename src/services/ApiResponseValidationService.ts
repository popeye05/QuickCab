import { ProviderResponse, RideOption, FareDetails, VehicleType } from '../types';
import { logger } from '../utils/logger';

/**
 * Validation error details
 */
export interface ValidationError {
  field: string;
  message: string;
  value?: any;
}

/**
 * Validation result for API responses
 */
export interface ValidationResult {
  isValid: boolean;
  errors: ValidationError[];
  warnings: string[];
  sanitizedData?: ProviderResponse;
}

/**
 * Configuration for validation rules
 */
interface ValidationConfig {
  strictMode: boolean;
  allowPartialData: boolean;
  maxResponseTime: number;
  requiredFields: string[];
  numericRanges: {
    [key: string]: { min: number; max: number };
  };
}

/**
 * Service responsible for validating API responses from all provider adapters
 * Ensures data integrity and handles malformed responses gracefully
 */
export class ApiResponseValidationService {
  private config: ValidationConfig;

  constructor(config?: Partial<ValidationConfig>) {
    this.config = {
      strictMode: false,
      allowPartialData: true,
      maxResponseTime: 30000, // 30 seconds
      requiredFields: ['provider', 'requestId', 'success', 'timestamp'],
      numericRanges: {
        'estimatedFare.totalEstimate': { min: 0, max: 10000 },
        'estimatedFare.baseFare': { min: 0, max: 10000 },
        'estimatedArrival': { min: 0, max: 7200 }, // Max 2 hours
        'responseTime': { min: 0, max: 30000 }
      },
      ...config
    };
  }

  /**
   * Validate a provider response for data integrity and completeness
   */
  validateProviderResponse(response: any, providerName: string): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: string[] = [];

    try {
      logger.debug('Validating provider response', { 
        provider: providerName,
        responseType: typeof response 
      });

      // Basic structure validation
      if (!this.isValidObject(response)) {
        return {
          isValid: false,
          errors: [{ field: 'root', message: 'Response must be a valid object' }],
          warnings: []
        };
      }

      // Validate required fields
      this.validateRequiredFields(response, errors);

      // Validate provider name consistency
      this.validateProviderName(response, providerName, errors);

      // Validate response structure
      this.validateResponseStructure(response, errors, warnings);

      // If success is true, validate ride data
      if (response.success === true) {
        this.validateRideData(response.data, errors, warnings);
      } else {
        this.validateErrorResponse(response, errors, warnings);
      }

      // Validate timestamps and timing
      this.validateTiming(response, errors, warnings);

      // Create sanitized response
      const sanitizedData = this.sanitizeResponse(response, warnings);

      const result: ValidationResult = {
        isValid: errors.length === 0,
        errors,
        warnings,
        sanitizedData: errors.length === 0 ? sanitizedData : undefined
      };

      logger.info('Response validation completed', {
        provider: providerName,
        isValid: result.isValid,
        errorCount: errors.length,
        warningCount: warnings.length
      });

      return result;

    } catch (error) {
      logger.error('Response validation failed', {
        provider: providerName,
        error: error instanceof Error ? error.message : 'Unknown error'
      });

      return {
        isValid: false,
        errors: [{ 
          field: 'validation', 
          message: 'Validation process failed: ' + (error instanceof Error ? error.message : 'Unknown error')
        }],
        warnings: []
      };
    }
  }

  /**
   * Validate multiple provider responses in batch
   */
  validateMultipleResponses(responses: any[], expectedProviders: string[]): ValidationResult[] {
    logger.info('Validating multiple provider responses', {
      responseCount: responses.length,
      expectedProviders
    });

    return responses.map((response, index) => {
      const providerName = response?.provider || expectedProviders[index] || `provider_${index}`;
      return this.validateProviderResponse(response, providerName);
    });
  }

  /**
   * Check if response has valid basic structure
   */
  private isValidObject(response: any): boolean {
    return response !== null && 
           response !== undefined && 
           typeof response === 'object' && 
           !Array.isArray(response);
  }

  /**
   * Validate required fields are present
   */
  private validateRequiredFields(response: any, errors: ValidationError[]): void {
    for (const field of this.config.requiredFields) {
      if (!(field in response) || response[field] === undefined || response[field] === null) {
        errors.push({
          field,
          message: `Required field '${field}' is missing or null`,
          value: response[field]
        });
      }
    }
  }

  /**
   * Validate provider name consistency
   */
  private validateProviderName(response: any, expectedProvider: string, errors: ValidationError[]): void {
    if (response.provider && response.provider !== expectedProvider) {
      errors.push({
        field: 'provider',
        message: `Provider name mismatch. Expected '${expectedProvider}', got '${response.provider}'`,
        value: response.provider
      });
    }
  }

  /**
   * Validate overall response structure
   */
  private validateResponseStructure(response: any, errors: ValidationError[], warnings: string[]): void {
    // Validate success field
    if (typeof response.success !== 'boolean') {
      errors.push({
        field: 'success',
        message: 'Success field must be a boolean',
        value: response.success
      });
    }

    // Validate requestId
    if (response.requestId && typeof response.requestId !== 'string') {
      errors.push({
        field: 'requestId',
        message: 'Request ID must be a string',
        value: response.requestId
      });
    }

    // Validate timestamp
    if (response.timestamp) {
      const timestamp = new Date(response.timestamp);
      if (isNaN(timestamp.getTime())) {
        errors.push({
          field: 'timestamp',
          message: 'Timestamp must be a valid date',
          value: response.timestamp
        });
      } else {
        // Check if timestamp is reasonable (not too old or in future)
        const now = new Date();
        const timeDiff = Math.abs(now.getTime() - timestamp.getTime());
        if (timeDiff > 300000) { // 5 minutes
          warnings.push(`Timestamp is ${Math.round(timeDiff / 1000)} seconds from current time`);
        }
      }
    }

    // Validate responseTime
    if (response.responseTime !== undefined) {
      if (typeof response.responseTime !== 'number' || response.responseTime < 0) {
        errors.push({
          field: 'responseTime',
          message: 'Response time must be a non-negative number',
          value: response.responseTime
        });
      } else if (response.responseTime > this.config.maxResponseTime) {
        warnings.push(`Response time ${response.responseTime}ms exceeds maximum ${this.config.maxResponseTime}ms`);
      }
    }
  }

  /**
   * Validate ride data for successful responses
   */
  private validateRideData(rideData: any, errors: ValidationError[], warnings: string[]): void {
    if (!rideData) {
      errors.push({
        field: 'data',
        message: 'Ride data is required for successful responses'
      });
      return;
    }

    // Validate vehicle type
    this.validateVehicleType(rideData.vehicleType, errors);

    // Validate fare details
    this.validateFareDetails(rideData.estimatedFare, errors, warnings);

    // Validate estimated arrival
    this.validateEstimatedArrival(rideData.estimatedArrival, errors, warnings);

    // Validate optional driver info
    if (rideData.driverInfo) {
      this.validateDriverInfo(rideData.driverInfo, errors, warnings);
    }

    // Validate optional vehicle info
    if (rideData.vehicleInfo) {
      this.validateVehicleInfo(rideData.vehicleInfo, errors, warnings);
    }
  }

  /**
   * Validate vehicle type
   */
  private validateVehicleType(vehicleType: any, errors: ValidationError[]): void {
    if (!vehicleType) {
      errors.push({
        field: 'data.vehicleType',
        message: 'Vehicle type is required',
        value: vehicleType
      });
      return;
    }

    const validVehicleTypes = Object.values(VehicleType);
    if (!validVehicleTypes.includes(vehicleType)) {
      errors.push({
        field: 'data.vehicleType',
        message: `Invalid vehicle type. Must be one of: ${validVehicleTypes.join(', ')}`,
        value: vehicleType
      });
    }
  }

  /**
   * Validate fare details
   */
  private validateFareDetails(fareDetails: any, errors: ValidationError[], warnings: string[]): void {
    if (!fareDetails) {
      errors.push({
        field: 'data.estimatedFare',
        message: 'Estimated fare is required'
      });
      return;
    }

    // Validate required fare fields
    const requiredFareFields = ['baseFare', 'currency', 'totalEstimate'];
    for (const field of requiredFareFields) {
      if (!(field in fareDetails) || fareDetails[field] === undefined || fareDetails[field] === null) {
        errors.push({
          field: `data.estimatedFare.${field}`,
          message: `Required fare field '${field}' is missing`,
          value: fareDetails[field]
        });
      }
    }

    // Validate numeric fare values
    this.validateNumericField(fareDetails.baseFare, 'data.estimatedFare.baseFare', errors);
    this.validateNumericField(fareDetails.totalEstimate, 'data.estimatedFare.totalEstimate', errors);

    // Validate currency
    if (fareDetails.currency && typeof fareDetails.currency !== 'string') {
      errors.push({
        field: 'data.estimatedFare.currency',
        message: 'Currency must be a string',
        value: fareDetails.currency
      });
    }

    // Validate surge multiplier if present
    if (fareDetails.surgeMultiplier !== undefined) {
      this.validateNumericField(fareDetails.surgeMultiplier, 'data.estimatedFare.surgeMultiplier', errors);
      if (typeof fareDetails.surgeMultiplier === 'number' && fareDetails.surgeMultiplier < 1) {
        warnings.push('Surge multiplier is less than 1.0');
      }
    }

    // Validate fare breakdown if present
    if (fareDetails.fareBreakdown) {
      this.validateFareBreakdown(fareDetails.fareBreakdown, errors, warnings);
    }

    // Logical validation
    if (typeof fareDetails.baseFare === 'number' && typeof fareDetails.totalEstimate === 'number') {
      if (fareDetails.totalEstimate < fareDetails.baseFare) {
        warnings.push('Total estimate is less than base fare');
      }
    }
  }

  /**
   * Validate fare breakdown array
   */
  private validateFareBreakdown(fareBreakdown: any, errors: ValidationError[], warnings: string[]): void {
    if (!Array.isArray(fareBreakdown)) {
      errors.push({
        field: 'data.estimatedFare.fareBreakdown',
        message: 'Fare breakdown must be an array',
        value: fareBreakdown
      });
      return;
    }

    fareBreakdown.forEach((component, index) => {
      if (!component || typeof component !== 'object') {
        errors.push({
          field: `data.estimatedFare.fareBreakdown[${index}]`,
          message: 'Fare component must be an object',
          value: component
        });
        return;
      }

      // Validate required component fields
      const requiredComponentFields = ['type', 'amount', 'description'];
      for (const field of requiredComponentFields) {
        if (!(field in component) || component[field] === undefined || component[field] === null) {
          errors.push({
            field: `data.estimatedFare.fareBreakdown[${index}].${field}`,
            message: `Required component field '${field}' is missing`,
            value: component[field]
          });
        }
      }

      // Validate amount is numeric
      this.validateNumericField(component.amount, `data.estimatedFare.fareBreakdown[${index}].amount`, errors);
    });
  }

  /**
   * Validate estimated arrival time
   */
  private validateEstimatedArrival(estimatedArrival: any, errors: ValidationError[], warnings: string[]): void {
    if (estimatedArrival === undefined || estimatedArrival === null) {
      errors.push({
        field: 'data.estimatedArrival',
        message: 'Estimated arrival is required',
        value: estimatedArrival
      });
      return;
    }

    this.validateNumericField(estimatedArrival, 'data.estimatedArrival', errors);

    if (typeof estimatedArrival === 'number') {
      const range = this.config.numericRanges['estimatedArrival'];
      if (estimatedArrival < range.min || estimatedArrival > range.max) {
        warnings.push(`Estimated arrival ${estimatedArrival} seconds is outside normal range (${range.min}-${range.max})`);
      }
    }
  }

  /**
   * Validate driver information
   */
  private validateDriverInfo(driverInfo: any, errors: ValidationError[], warnings: string[]): void {
    if (!driverInfo || typeof driverInfo !== 'object') {
      warnings.push('Driver info should be an object');
      return;
    }

    // Validate driver name
    if (driverInfo.name && typeof driverInfo.name !== 'string') {
      warnings.push('Driver name should be a string');
    }

    // Validate driver rating
    if (driverInfo.rating !== undefined) {
      this.validateNumericField(driverInfo.rating, 'data.driverInfo.rating', [], warnings);
      if (typeof driverInfo.rating === 'number' && (driverInfo.rating < 0 || driverInfo.rating > 5)) {
        warnings.push('Driver rating should be between 0 and 5');
      }
    }
  }

  /**
   * Validate vehicle information
   */
  private validateVehicleInfo(vehicleInfo: any, errors: ValidationError[], warnings: string[]): void {
    if (!vehicleInfo || typeof vehicleInfo !== 'object') {
      warnings.push('Vehicle info should be an object');
      return;
    }

    const stringFields = ['make', 'model', 'color', 'licensePlate'];
    for (const field of stringFields) {
      if (vehicleInfo[field] && typeof vehicleInfo[field] !== 'string') {
        warnings.push(`Vehicle ${field} should be a string`);
      }
    }
  }

  /**
   * Validate error response structure
   */
  private validateErrorResponse(response: any, errors: ValidationError[], warnings: string[]): void {
    if (!response.error) {
      warnings.push('Error response should include error message');
      return;
    }

    if (typeof response.error !== 'string') {
      warnings.push('Error message should be a string');
    }

    // Check if data is present in error response
    if (response.data) {
      warnings.push('Error response should not include data field');
    }
  }

  /**
   * Validate timing information
   */
  private validateTiming(response: any, errors: ValidationError[], warnings: string[]): void {
    // Validate response time is within acceptable range
    if (typeof response.responseTime === 'number') {
      const range = this.config.numericRanges['responseTime'];
      if (response.responseTime < range.min || response.responseTime > range.max) {
        warnings.push(`Response time ${response.responseTime}ms is outside acceptable range`);
      }
    }
  }

  /**
   * Validate numeric field
   */
  private validateNumericField(
    value: any, 
    fieldPath: string, 
    errors: ValidationError[], 
    warnings: string[] = []
  ): void {
    if (value === undefined || value === null) return;

    if (typeof value !== 'number' || isNaN(value)) {
      errors.push({
        field: fieldPath,
        message: 'Field must be a valid number',
        value
      });
      return;
    }

    if (value < 0) {
      errors.push({
        field: fieldPath,
        message: 'Field must be non-negative',
        value
      });
    }

    // Check against configured ranges
    const range = this.config.numericRanges[fieldPath.replace('data.', '')];
    if (range && (value < range.min || value > range.max)) {
      warnings.push(`${fieldPath} value ${value} is outside expected range (${range.min}-${range.max})`);
    }
  }

  /**
   * Sanitize response data by removing invalid fields and applying defaults
   */
  private sanitizeResponse(response: any, warnings: string[]): ProviderResponse {
    const sanitized: any = {
      provider: response.provider || 'unknown',
      requestId: response.requestId || '',
      success: Boolean(response.success),
      timestamp: response.timestamp ? new Date(response.timestamp) : new Date(),
      responseTime: typeof response.responseTime === 'number' ? response.responseTime : 0
    };

    // Handle successful response data
    if (sanitized.success && response.data) {
      sanitized.data = this.sanitizeRideData(response.data, warnings);
    }

    // Handle error response
    if (!sanitized.success) {
      sanitized.error = typeof response.error === 'string' ? response.error : 'Unknown error';
    }

    return sanitized as ProviderResponse;
  }

  /**
   * Sanitize ride data
   */
  private sanitizeRideData(rideData: any, warnings: string[]): RideOption {
    const sanitized: any = {
      vehicleType: rideData.vehicleType || VehicleType.ECONOMY,
      estimatedArrival: typeof rideData.estimatedArrival === 'number' ? rideData.estimatedArrival : 300
    };

    // Sanitize fare details
    if (rideData.estimatedFare) {
      sanitized.estimatedFare = this.sanitizeFareDetails(rideData.estimatedFare, warnings);
    } else {
      sanitized.estimatedFare = {
        baseFare: 0,
        currency: 'USD',
        totalEstimate: 0
      };
      warnings.push('Missing fare details, using defaults');
    }

    // Include optional fields if valid
    if (rideData.driverInfo && typeof rideData.driverInfo === 'object') {
      sanitized.driverInfo = rideData.driverInfo;
    }

    if (rideData.vehicleInfo && typeof rideData.vehicleInfo === 'object') {
      sanitized.vehicleInfo = rideData.vehicleInfo;
    }

    return sanitized as RideOption;
  }

  /**
   * Sanitize fare details
   */
  private sanitizeFareDetails(fareDetails: any, warnings: string[]): FareDetails {
    const sanitized: FareDetails = {
      baseFare: typeof fareDetails.baseFare === 'number' ? fareDetails.baseFare : 0,
      currency: typeof fareDetails.currency === 'string' ? fareDetails.currency : 'USD',
      totalEstimate: typeof fareDetails.totalEstimate === 'number' ? fareDetails.totalEstimate : 0
    };

    // Include optional fields if valid
    if (typeof fareDetails.surgeMultiplier === 'number') {
      sanitized.surgeMultiplier = fareDetails.surgeMultiplier;
    }

    if (Array.isArray(fareDetails.fareBreakdown)) {
      sanitized.fareBreakdown = fareDetails.fareBreakdown.filter((component: any) => 
        component && 
        typeof component === 'object' && 
        typeof component.amount === 'number' &&
        typeof component.type === 'string' &&
        typeof component.description === 'string'
      );
    }

    return sanitized;
  }

  /**
   * Update validation configuration
   */
  updateConfig(newConfig: Partial<ValidationConfig>): void {
    this.config = { ...this.config, ...newConfig };
    logger.info('Validation configuration updated', { config: this.config });
  }

  /**
   * Get current validation configuration
   */
  getConfig(): ValidationConfig {
    return { ...this.config };
  }
}