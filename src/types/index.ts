// Core data types for QuickCab system

export interface Location {
  latitude: number;
  longitude: number;
  address: string;
  placeId?: string;
}

export interface SavedLocation {
  name: string;
  location: Location;
}

export interface UserPreferences {
  preferredProviders: string[];
  defaultSortCriteria: SortCriteria;
  maxWaitTime: number;
  priceRange: PriceRange;
  vehicleTypePreferences: VehicleType[];
}

export interface UserProfile {
  userId: string;
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  phoneNumber: string;
  preferences: UserPreferences;
  savedLocations: SavedLocation[];
  createdAt: Date;
  updatedAt: Date;
}

export interface RideRequest {
  requestId: string;
  userId: string;
  pickupLocation: Location;
  destination: Location;
  requestedTime: Date;
  vehicleType?: VehicleType;
  preferences: UserPreferences;
  status: RequestStatus;
}

export interface ProviderResponse {
  provider: string;
  requestId: string;
  success: boolean;
  data?: RideOption;
  error?: string;
  timestamp: Date;
  responseTime: number;
}

export interface RideOption {
  vehicleType: VehicleType;
  estimatedFare: FareDetails;
  estimatedArrival: number;
  driverInfo?: DriverInfo;
  vehicleInfo?: VehicleInfo;
}

export interface FareDetails {
  baseFare: number;
  currency: string;
  surgeMultiplier?: number;
  totalEstimate: number;
  fareBreakdown?: FareComponent[];
}

export interface FareComponent {
  type: string;
  amount: number;
  description: string;
}

export interface DriverInfo {
  name: string;
  rating: number;
  phoneNumber?: string;
}

export interface VehicleInfo {
  make: string;
  model: string;
  color: string;
  licensePlate: string;
}

export interface NormalizedRide {
  provider: string;
  vehicleType: VehicleType;
  price: number;
  currency: string;
  estimatedArrival: number;
  savings?: number;
  confidence: number;
  deepLink: string;
  originalResponse: ProviderResponse;
}

export interface PriceRange {
  min: number;
  max: number;
}

export interface FilterOptions {
  vehicleTypes?: VehicleType[];
  priceRange?: PriceRange;
  maxWaitTime?: number;
  providers?: string[];
}

export interface SavingsInfo {
  totalSavings: number;
  percentageSavings: number;
  cheapestOption: NormalizedRide;
  mostExpensiveOption: NormalizedRide;
}

// Enums
export enum VehicleType {
  ECONOMY = 'economy',
  PREMIUM = 'premium',
  SUV = 'suv',
  LUXURY = 'luxury',
  BIKE = 'bike',
  AUTO = 'auto',
}

export enum SortCriteria {
  PRICE = 'price',
  TIME = 'time',
  RATING = 'rating',
  PROVIDER_PREFERENCE = 'provider_preference',
}

export enum RequestStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

// API Response types
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    timestamp: string;
  };
}

export interface AuthResult {
  success: boolean;
  user?: {
    userId: string;
    email: string;
    firstName: string;
    lastName: string;
  };
  tokens?: {
    accessToken: string;
    refreshToken: string;
  };
  error?: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface UserContext {
  userId: string;
  email: string;
}

// Provider configuration
export interface ProviderConfig {
  name: string;
  baseUrl: string;
  apiKey: string;
  timeout: number;
  retryAttempts: number;
  enabled: boolean;
}