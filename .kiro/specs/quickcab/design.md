# Design Document: QuickCab

## Overview

QuickCab is a real-time ride fare aggregation and comparison system that provides users with unified access to multiple ride-sharing platforms. The system follows a microservices architecture with a React Native frontend, Node.js backend, and MongoDB database. The core design emphasizes asynchronous processing, real-time data aggregation, and scalable concurrent operations to handle multiple provider APIs efficiently.

The system operates by accepting user ride requests, simultaneously querying multiple ride-sharing provider APIs (Uber, Ola, Rapido), normalizing the responses into a unified format, and presenting sorted comparison results to users. Deep-link integration enables seamless booking redirection to the selected provider's application.

## Architecture

### High-Level Architecture

```mermaid
graph TB
    subgraph "Client Layer"
        RN[React Native App]
    end
    
    subgraph "API Gateway"
        AG[Express.js API Gateway]
    end
    
    subgraph "Service Layer"
        AS[Auth Service]
        FA[Fare Aggregator Service]
        CE[Comparison Engine]
        UMS[User Management Service]
    end
    
    subgraph "External APIs"
        UA[Uber API]
        OA[Ola API]
        RA[Rapido API]
        GA[Google Maps API]
    end
    
    subgraph "Data Layer"
        MDB[(MongoDB)]
        RC[(Redis Cache)]
    end
    
    RN --> AG
    AG --> AS
    AG --> FA
    AG --> CE
    AG --> UMS
    
    FA --> UA
    FA --> OA
    FA --> RA
    FA --> GA
    
    AS --> MDB
    UMS --> MDB
    FA --> RC
    CE --> RC
```

### Technology Stack

- **Frontend**: React Native (cross-platform mobile application)
- **Backend**: Node.js with Express.js framework
- **Database**: MongoDB for persistent data storage
- **Cache**: Redis for session management and API response caching
- **Authentication**: JSON Web Tokens (JWT)
- **External APIs**: Provider APIs (Uber, Ola, Rapido), Google Maps API for geocoding
- **Real-time Communication**: WebSocket connections for live updates

### Deployment Architecture

The system is designed for cloud deployment with horizontal scaling capabilities:

- **Load Balancer**: Distributes incoming requests across multiple API Gateway instances
- **Container Orchestration**: Docker containers managed by Kubernetes for auto-scaling
- **Database Clustering**: MongoDB replica sets for high availability
- **Cache Layer**: Redis cluster for distributed caching
- **CDN**: Content delivery network for static assets and API response caching

## Components and Interfaces

### Core Services

#### 1. Authentication Service (AS)
**Responsibility**: User authentication, authorization, and session management

**Key Methods**:
- `registerUser(userData)`: Creates new user account with encrypted password
- `authenticateUser(credentials)`: Validates credentials and returns JWT token
- `validateToken(token)`: Verifies JWT token validity and extracts user information
- `refreshToken(refreshToken)`: Issues new access token using refresh token

**Interface**:
```typescript
interface AuthService {
  registerUser(userData: UserRegistration): Promise<AuthResult>
  authenticateUser(credentials: LoginCredentials): Promise<AuthResult>
  validateToken(token: string): Promise<UserContext>
  refreshToken(refreshToken: string): Promise<TokenPair>
}
```

#### 2. Fare Aggregator Service (FA)
**Responsibility**: Orchestrates simultaneous API calls to multiple ride-sharing providers

**Key Methods**:
- `aggregateFares(rideRequest)`: Initiates parallel API calls to all configured providers
- `queryProvider(provider, rideRequest)`: Makes API call to specific provider
- `handleProviderTimeout(provider)`: Manages provider API timeouts and failures
- `cacheResponse(provider, response)`: Stores API responses in Redis cache

**Interface**:
```typescript
interface FareAggregatorService {
  aggregateFares(request: RideRequest): Promise<ProviderResponse[]>
  queryProvider(provider: ProviderConfig, request: RideRequest): Promise<ProviderResponse>
  handleProviderTimeout(provider: string): void
  cacheResponse(key: string, response: ProviderResponse): Promise<void>
}
```

#### 3. Comparison Engine (CE)
**Responsibility**: Data normalization, sorting, and filtering of ride options

**Key Methods**:
- `normalizeData(providerResponses)`: Converts provider-specific data to unified format
- `sortResults(normalizedData, criteria)`: Sorts results by user-specified criteria
- `filterResults(results, filters)`: Applies user filters to result set
- `calculateSavings(results)`: Computes savings compared to most expensive option

**Interface**:
```typescript
interface ComparisonEngine {
  normalizeData(responses: ProviderResponse[]): Promise<NormalizedRide[]>
  sortResults(rides: NormalizedRide[], criteria: SortCriteria): NormalizedRide[]
  filterResults(rides: NormalizedRide[], filters: FilterOptions): NormalizedRide[]
  calculateSavings(rides: NormalizedRide[]): SavingsInfo
}
```

#### 4. User Management Service (UMS)
**Responsibility**: User profile management, preferences, and saved locations

**Key Methods**:
- `getUserProfile(userId)`: Retrieves complete user profile information
- `updateUserPreferences(userId, preferences)`: Updates user preferences and settings
- `saveLocation(userId, location)`: Adds location to user's saved locations
- `getUserHistory(userId)`: Retrieves user's ride comparison history

**Interface**:
```typescript
interface UserManagementService {
  getUserProfile(userId: string): Promise<UserProfile>
  updateUserPreferences(userId: string, preferences: UserPreferences): Promise<void>
  saveLocation(userId: string, location: SavedLocation): Promise<void>
  getUserHistory(userId: string): Promise<RideHistory[]>
}
```

### External API Integration Layer

#### Provider API Adapter
**Responsibility**: Standardizes communication with different ride-sharing provider APIs

Each provider requires a specific adapter that handles:
- API authentication and rate limiting
- Request format transformation
- Response parsing and error handling
- Retry logic and circuit breaker patterns

**Interface**:
```typescript
interface ProviderAdapter {
  authenticate(): Promise<void>
  getFareEstimate(request: StandardRideRequest): Promise<ProviderResponse>
  checkAvailability(): Promise<boolean>
  generateDeepLink(rideDetails: RideDetails): string
}
```

### API Endpoints

#### Authentication Endpoints
- `POST /api/auth/register` - User registration
- `POST /api/auth/login` - User authentication
- `POST /api/auth/refresh` - Token refresh
- `POST /api/auth/logout` - User logout

#### Ride Comparison Endpoints
- `POST /api/rides/compare` - Initiate fare comparison
- `GET /api/rides/status/{requestId}` - Check comparison status
- `POST /api/rides/book` - Generate deep-link for booking

#### User Management Endpoints
- `GET /api/users/profile` - Get user profile
- `PUT /api/users/profile` - Update user profile
- `POST /api/users/locations` - Save new location
- `GET /api/users/history` - Get ride history

## Data Models

### User Profile Model
```typescript
interface UserProfile {
  userId: string
  email: string
  passwordHash: string
  firstName: string
  lastName: string
  phoneNumber: string
  preferences: UserPreferences
  savedLocations: SavedLocation[]
  createdAt: Date
  updatedAt: Date
}

interface UserPreferences {
  preferredProviders: string[]
  defaultSortCriteria: SortCriteria
  maxWaitTime: number
  priceRange: PriceRange
  vehicleTypePreferences: VehicleType[]
}
```

### Ride Request Model
```typescript
interface RideRequest {
  requestId: string
  userId: string
  pickupLocation: Location
  destination: Location
  requestedTime: Date
  vehicleType?: VehicleType
  preferences: UserPreferences
  status: RequestStatus
}

interface Location {
  latitude: number
  longitude: number
  address: string
  placeId?: string
}
```

### Provider Response Model
```typescript
interface ProviderResponse {
  provider: string
  requestId: string
  success: boolean
  data?: RideOption
  error?: string
  timestamp: Date
  responseTime: number
}

interface RideOption {
  vehicleType: VehicleType
  estimatedFare: FareDetails
  estimatedArrival: number
  driverInfo?: DriverInfo
  vehicleInfo?: VehicleInfo
}

interface FareDetails {
  baseFare: number
  currency: string
  surgeMultiplier?: number
  totalEstimate: number
  fareBreakdown?: FareComponent[]
}
```

### Normalized Data Model
```typescript
interface NormalizedRide {
  provider: string
  vehicleType: VehicleType
  price: number
  currency: string
  estimatedArrival: number
  savings?: number
  confidence: number
  deepLink: string
  originalResponse: ProviderResponse
}
```

### Database Schema

#### Users Collection
```javascript
{
  _id: ObjectId,
  userId: String (unique),
  email: String (unique),
  passwordHash: String,
  profile: {
    firstName: String,
    lastName: String,
    phoneNumber: String
  },
  preferences: {
    preferredProviders: [String],
    defaultSortCriteria: String,
    maxWaitTime: Number,
    priceRange: {
      min: Number,
      max: Number
    }
  },
  savedLocations: [{
    name: String,
    location: {
      latitude: Number,
      longitude: Number,
      address: String
    }
  }],
  createdAt: Date,
  updatedAt: Date
}
```

#### Ride History Collection
```javascript
{
  _id: ObjectId,
  userId: String,
  requestId: String,
  pickupLocation: {
    latitude: Number,
    longitude: Number,
    address: String
  },
  destination: {
    latitude: Number,
    longitude: Number,
    address: String
  },
  comparisonResults: [{
    provider: String,
    price: Number,
    estimatedArrival: Number,
    selected: Boolean
  }],
  selectedProvider: String,
  timestamp: Date
}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Based on the prework analysis and property reflection to eliminate redundancy, the following properties validate the core functionality of QuickCab:

### Property 1: User Authentication Round Trip
*For any* valid user registration data, creating an account and then authenticating with those credentials should succeed and provide access to personalized features
**Validates: Requirements 1.1, 1.2**

### Property 2: Data Persistence Consistency  
*For any* user profile updates or saved locations, the changes should be immediately persisted and retrievable in subsequent queries
**Validates: Requirements 1.3, 2.3**

### Property 3: Input Validation Robustness
*For any* invalid location data or authentication credentials, the system should return appropriate error messages without exposing sensitive information
**Validates: Requirements 1.5, 2.4**

### Property 4: Multi-Provider API Aggregation
*For any* ride request, the system should simultaneously query all configured provider APIs and collect responses within the timeout period, continuing operation even if some providers fail
**Validates: Requirements 3.1, 3.2, 3.3**

### Property 5: Data Normalization Preservation
*For any* set of provider responses, normalization should produce a unified format while preserving all original provider-specific details
**Validates: Requirements 4.1, 4.2, 4.3**

### Property 6: Graceful Error Handling
*For any* incomplete or invalid provider data, the system should handle it gracefully with appropriate defaults and continue processing other valid data
**Validates: Requirements 4.4, 4.5**

### Property 7: Comparison Engine Correctness
*For any* normalized ride data and user-specified criteria, sorting and filtering should produce results ordered by user priority with accurate savings calculations
**Validates: Requirements 5.1, 5.2, 5.3, 5.4**

### Property 8: Deep-Link Generation Consistency
*For any* selected ride option, the generated deep-link should contain all required parameters (pickup, destination, ride type) and track successful redirections
**Validates: Requirements 7.1, 7.2, 7.4**

### Property 9: System Resilience Under Load
*For any* number of concurrent user requests, the system should process them without degradation and implement graceful degradation strategies under high load
**Validates: Requirements 8.1, 8.3, 9.1**

### Property 10: Performance Optimization
*For any* frequently requested route, caching should improve response times and database queries should be optimized to meet the 10-second response requirement
**Validates: Requirements 8.2, 8.4, 8.5**

### Property 11: Security and Privacy Compliance
*For any* user data transmission or storage, encryption should be applied using industry-standard protocols and passwords should be securely hashed with salt
**Validates: Requirements 10.1, 10.2, 10.3**

### Property 12: Complete System Recovery
*For any* system failure scenario, error logging should capture all incidents and the system should resume normal operations automatically upon recovery
**Validates: Requirements 9.2, 9.4, 9.5**

## Error Handling

### Error Categories and Strategies

#### 1. Provider API Errors
- **Timeout Errors**: Implement exponential backoff with circuit breaker pattern
- **Rate Limiting**: Queue requests and implement graceful degradation
- **Authentication Failures**: Refresh tokens automatically and retry
- **Service Unavailability**: Continue with available providers and cache last known good responses

#### 2. Data Processing Errors
- **Invalid Location Data**: Return descriptive error messages with suggested corrections
- **Normalization Failures**: Log errors and exclude problematic responses from results
- **Missing Required Fields**: Apply sensible defaults and flag incomplete data

#### 3. System-Level Errors
- **Database Connection Issues**: Implement connection pooling with automatic retry
- **Memory/Performance Issues**: Implement request throttling and resource monitoring
- **Network Connectivity**: Provide offline mode with cached data when possible

#### 4. User Input Errors
- **Invalid Credentials**: Return generic error messages to prevent user enumeration
- **Malformed Requests**: Validate all inputs and provide clear error descriptions
- **Permission Denied**: Handle GPS and location permission gracefully

### Error Response Format
```typescript
interface ErrorResponse {
  success: false
  error: {
    code: string
    message: string
    details?: any
    timestamp: Date
    requestId: string
  }
}
```

### Logging Strategy
- **Structured Logging**: Use JSON format with consistent fields across all services
- **Log Levels**: ERROR for failures, WARN for degraded performance, INFO for normal operations
- **Correlation IDs**: Track requests across all services for debugging
- **Sensitive Data**: Never log passwords, tokens, or personal information

## Testing Strategy

### Dual Testing Approach

The QuickCab system requires both unit testing and property-based testing to ensure comprehensive coverage:

**Unit Tests**: Focus on specific examples, edge cases, and integration points between components. Unit tests validate concrete scenarios and catch specific bugs in implementation details.

**Property Tests**: Verify universal properties across all inputs through randomization. Property tests ensure general correctness by testing the system with hundreds of generated inputs per property.

Together, these approaches provide comprehensive coverage where unit tests catch concrete bugs and property tests verify general correctness across the entire input space.

### Property-Based Testing Configuration

**Testing Library**: Use `fast-check` for JavaScript/TypeScript property-based testing
**Test Configuration**: Minimum 100 iterations per property test to ensure adequate randomization coverage
**Test Tagging**: Each property test must reference its design document property using the format:
- **Feature: quickcab, Property {number}: {property_text}**

### Property Test Implementation Requirements

Each correctness property must be implemented as a single property-based test:

1. **Property 1**: Generate random user registration data, test authentication round trip
   - **Feature: quickcab, Property 1: User Authentication Round Trip**

2. **Property 2**: Generate random profile updates, verify persistence consistency
   - **Feature: quickcab, Property 2: Data Persistence Consistency**

3. **Property 3**: Generate invalid inputs, verify appropriate error responses
   - **Feature: quickcab, Property 3: Input Validation Robustness**

4. **Property 4**: Generate ride requests, verify multi-provider API aggregation
   - **Feature: quickcab, Property 4: Multi-Provider API Aggregation**

5. **Property 5**: Generate provider responses, verify normalization preservation
   - **Feature: quickcab, Property 5: Data Normalization Preservation**

6. **Property 6**: Generate incomplete data, verify graceful error handling
   - **Feature: quickcab, Property 6: Graceful Error Handling**

7. **Property 7**: Generate ride data and criteria, verify comparison correctness
   - **Feature: quickcab, Property 7: Comparison Engine Correctness**

8. **Property 8**: Generate ride selections, verify deep-link consistency
   - **Feature: quickcab, Property 8: Deep-Link Generation Consistency**

9. **Property 9**: Generate concurrent requests, verify system resilience
   - **Feature: quickcab, Property 9: System Resilience Under Load**

10. **Property 10**: Generate route requests, verify performance optimization
    - **Feature: quickcab, Property 10: Performance Optimization**

11. **Property 11**: Generate user data, verify security compliance
    - **Feature: quickcab, Property 11: Security and Privacy Compliance**

12. **Property 12**: Generate failure scenarios, verify system recovery
    - **Feature: quickcab, Property 12: Complete System Recovery**

### Unit Testing Focus Areas

Unit tests should concentrate on:
- **API Integration Points**: Test specific provider API response handling
- **Edge Cases**: Empty responses, malformed data, network timeouts
- **Business Logic**: Fare calculation algorithms, sorting logic, filtering rules
- **Security Functions**: JWT token validation, password hashing, input sanitization
- **Database Operations**: CRUD operations, query optimization, connection handling

### Integration Testing

- **End-to-End Flows**: Complete user journey from request to booking redirection
- **Provider API Mocking**: Test with simulated provider responses for reliability
- **Performance Testing**: Load testing with concurrent users and provider failures
- **Security Testing**: Authentication flows, data encryption, input validation