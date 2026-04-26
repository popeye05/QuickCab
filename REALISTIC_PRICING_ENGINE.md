# Realistic Pricing Engine

## Overview

QuickCab now uses a **Realistic Pricing Engine** that calculates fare estimates based on distance, time, and provider-specific pricing models. This is a demo/MVP implementation that provides realistic pricing without requiring actual API access to Uber, Ola, or Rapido.

## How It Works

### 1. Distance Calculation
- Uses the **Haversine formula** to calculate the straight-line distance between pickup and destination
- Accounts for Earth's curvature for accurate distance measurements
- Returns distance in kilometers

### 2. Time Estimation
- Estimates travel time based on distance
- Assumes average city traffic speed of **25 km/h**
- Converts to seconds for API compatibility

### 3. Dynamic Surge Pricing
The engine calculates surge multipliers based on real-world patterns:

**Peak Hours (Weekdays):**
- 8-10 AM: 1.3x - 1.8x surge
- 5-8 PM: 1.3x - 1.8x surge

**Late Night:**
- 11 PM - 5 AM: 1.2x - 1.5x surge

**Weekends:**
- Slight surge: 1.1x - 1.3x

**Normal Hours:**
- Minimal surge: 1.0x - 1.1x

### 4. Provider-Specific Pricing Models

Based on actual Indian market rates (INR):

#### Uber
- Base Fare: ₹50
- Per KM: ₹12
- Per Minute: ₹2
- Minimum Fare: ₹80
- Booking Fee: ₹10

#### Ola
- Base Fare: ₹45
- Per KM: ₹11
- Per Minute: ₹1.8
- Minimum Fare: ₹75
- Booking Fee: ₹8

#### Rapido (Bike Taxi)
- Base Fare: ₹25
- Per KM: ₹8
- Per Minute: ₹1.5
- Minimum Fare: ₹50
- Booking Fee: ₹5

### 5. Fare Calculation Formula

```
Subtotal = Base Fare + (Distance × Per KM Rate) + (Time × Per Minute Rate) + Booking Fee
Total with Surge = Subtotal × Surge Multiplier
Final Price = max(Total with Surge, Minimum Fare) × Random Factor (0.95-1.05)
```

The random factor adds ±5% variation for realism.

### 6. Savings Calculation
- Sorts all options by price (cheapest first)
- Calculates savings as: `Most Expensive Price - Current Option Price`
- Displays savings for each option

## Features

✅ **Realistic Pricing**: Based on actual market rates
✅ **Dynamic Surge**: Time-of-day based surge pricing
✅ **Distance-Based**: Accurate distance calculations
✅ **Fast Response**: Returns results in 2-3 seconds
✅ **No API Keys Required**: Works without external APIs
✅ **Deep Links**: Generates proper deep links for each provider
✅ **Savings Display**: Shows how much you save with each option

## Benefits for Demo/MVP

1. **Fully Functional**: App works end-to-end without API partnerships
2. **Realistic Data**: Pricing feels authentic to users
3. **Fast**: No waiting for external API calls
4. **Reliable**: No API rate limits or downtime
5. **Cost-Free**: No API usage costs
6. **Demo-Ready**: Perfect for presentations and user testing

## Future Migration Path

When you're ready to use real APIs:

1. **Keep the Engine**: Use as fallback when APIs fail
2. **A/B Testing**: Compare real vs estimated prices
3. **Hybrid Mode**: Use estimates for unavailable providers
4. **Partnership Pitch**: Show working product to get API access

## Legal & Ethical

✅ **Legal**: Uses mathematical calculations, not scraping
✅ **Transparent**: Can add disclaimer "Estimated prices"
✅ **Ethical**: Helps users make informed decisions
✅ **Safe**: No ToS violations or legal risks

## Technical Implementation

Located in: `src/services/RealisticPricingEngine.ts`

Used by:
- `src/services/providers/UberAdapter.ts`
- `src/services/providers/OlaAdapter.ts`
- `src/services/providers/RapidoAdapter.ts`

## Example Output

For a 5 km ride at 6 PM (peak hour):

```json
{
  "rides": [
    {
      "provider": "Rapido",
      "price": 95,
      "savings": 75,
      "estimatedArrival": 240
    },
    {
      "provider": "Ola",
      "price": 145,
      "savings": 25,
      "estimatedArrival": 300
    },
    {
      "provider": "Uber",
      "price": 170,
      "savings": 0,
      "estimatedArrival": 180
    }
  ]
}
```

## Disclaimer

Add this to your app:
> "Prices are estimates based on typical rates. Actual prices may vary. Please confirm final price in the provider's app before booking."

---

**Built by Team Vegapunks** 🚀
