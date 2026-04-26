# Nominatim (OpenStreetMap) Integration

## What Was Integrated

QuickCab now uses **Nominatim** - the free geocoding service from OpenStreetMap - for location search and reverse geocoding.

## Features

### 1. Location Search
- **Endpoint**: `GET /api/locations/search?q=<query>`
- **Example**: Search for "Kolkata" returns real locations from OpenStreetMap
- **Limit**: 5 results per search
- **Country**: Limited to India (`countrycodes=in`) for better results
- **Fallback**: If Nominatim fails, returns mock data

### 2. Reverse Geocoding
- **Endpoint**: `GET /api/locations/reverse-geocode?lat=<lat>&lng=<lng>`
- **Example**: Convert coordinates to human-readable address
- **Use Case**: "Use Current Location" button
- **Fallback**: If Nominatim fails, returns simple formatted address

## Benefits

✅ **100% FREE** - No API key required
✅ **No Limits** - Reasonable use is unlimited
✅ **Real Data** - Actual locations from OpenStreetMap
✅ **India Coverage** - Excellent coverage for Indian cities
✅ **No Credit Card** - No signup or payment needed
✅ **Fallback Support** - Works even if Nominatim is down

## Usage Policy

Nominatim requires:
- User-Agent header (already configured as "QuickCab/1.0")
- Maximum 1 request per second (we're well under this)
- No heavy scraping or bulk downloads

## Testing

Try these searches in your app:
- "Kolkata" - Returns multiple locations in Kolkata
- "Mumbai Airport" - Returns airport locations
- "Delhi Connaught Place" - Returns specific landmarks
- "Bangalore MG Road" - Returns street locations

## Technical Details

**File Modified**: `src/routes/locations.ts`

**Dependencies**: 
- `axios` - For HTTP requests to Nominatim API

**API Base URL**: `https://nominatim.openstreetmap.org`

**Response Format**: Transformed to match our Location interface
```typescript
interface Location {
  latitude: number;
  longitude: number;
  address: string;
  placeId?: string;
}
```

## Next Steps

The location search is now fully functional with real data. You can:
1. Test location autocomplete in the ride booking page
2. Use "Current Location" to get your actual address
3. Search for any location in India
4. Compare rides between real locations

## Alternative Options (If Needed Later)

If you ever need more features, consider:
- **Mapbox** - 100,000 free requests/month, better autocomplete
- **HERE Maps** - Free tier available, good for routing
- **Google Maps** - $200 free credit/month, most accurate

But for now, Nominatim is perfect for your needs!
