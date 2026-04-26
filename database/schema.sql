-- QuickCab Database Schema for Supabase
-- This file contains the SQL schema for the QuickCab application

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Create custom types for enums
CREATE TYPE vehicle_type AS ENUM (
  'economy',
  'premium', 
  'suv',
  'luxury',
  'bike',
  'auto'
);

CREATE TYPE sort_criteria AS ENUM (
  'price',
  'time',
  'rating',
  'provider_preference'
);

CREATE TYPE request_status AS ENUM (
  'pending',
  'processing',
  'completed',
  'failed',
  'cancelled'
);

-- Users table
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id VARCHAR(255) UNIQUE NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  first_name VARCHAR(50) NOT NULL,
  last_name VARCHAR(50) NOT NULL,
  phone_number VARCHAR(20) NOT NULL,
  preferences JSONB DEFAULT '{
    "preferredProviders": [],
    "defaultSortCriteria": "price",
    "maxWaitTime": 15,
    "priceRange": {"min": 0, "max": 1000},
    "vehicleTypePreferences": []
  }'::jsonb,
  saved_locations JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Ride history table
CREATE TABLE ride_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id VARCHAR(255) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  request_id VARCHAR(255) NOT NULL,
  pickup_location JSONB NOT NULL,
  destination JSONB NOT NULL,
  comparison_results JSONB DEFAULT '[]'::jsonb,
  selected_provider VARCHAR(100),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for performance
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_user_id ON users(user_id);
CREATE INDEX idx_users_created_at ON users(created_at);
CREATE INDEX idx_ride_history_user_id ON ride_history(user_id);
CREATE INDEX idx_ride_history_created_at ON ride_history(created_at);
CREATE INDEX idx_ride_history_request_id ON ride_history(request_id);

-- Create function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

-- Create trigger to automatically update updated_at
CREATE TRIGGER update_users_updated_at 
  BEFORE UPDATE ON users 
  FOR EACH ROW 
  EXECUTE FUNCTION update_updated_at_column();

-- Add constraints for data validation
ALTER TABLE users ADD CONSTRAINT check_email_format 
  CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$');

ALTER TABLE users ADD CONSTRAINT check_phone_format 
  CHECK (phone_number ~* '^\+?[\d\s\-\(\)]{10,15}$');

ALTER TABLE users ADD CONSTRAINT check_first_name_length 
  CHECK (LENGTH(first_name) >= 1 AND LENGTH(first_name) <= 50);

ALTER TABLE users ADD CONSTRAINT check_last_name_length 
  CHECK (LENGTH(last_name) >= 1 AND LENGTH(last_name) <= 50);

-- Add JSON schema validation for preferences
ALTER TABLE users ADD CONSTRAINT check_preferences_schema
  CHECK (
    jsonb_typeof(preferences) = 'object' AND
    preferences ? 'preferredProviders' AND
    preferences ? 'defaultSortCriteria' AND
    preferences ? 'maxWaitTime' AND
    preferences ? 'priceRange' AND
    preferences ? 'vehicleTypePreferences' AND
    jsonb_typeof(preferences->'preferredProviders') = 'array' AND
    jsonb_typeof(preferences->'maxWaitTime') = 'number' AND
    jsonb_typeof(preferences->'priceRange') = 'object' AND
    jsonb_typeof(preferences->'vehicleTypePreferences') = 'array'
  );

-- Add JSON schema validation for saved_locations
ALTER TABLE users ADD CONSTRAINT check_saved_locations_schema
  CHECK (
    jsonb_typeof(saved_locations) = 'array' AND
    jsonb_array_length(saved_locations) <= 10
  );

-- Row Level Security (RLS) policies
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE ride_history ENABLE ROW LEVEL SECURITY;

-- Users can only access their own data
CREATE POLICY users_own_data ON users
  FOR ALL USING (auth.uid()::text = user_id);

-- Users can only access their own ride history
CREATE POLICY ride_history_own_data ON ride_history
  FOR ALL USING (auth.uid()::text = user_id);

-- Grant necessary permissions
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON users TO anon, authenticated;
GRANT ALL ON ride_history TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Create a function to generate user_id
CREATE OR REPLACE FUNCTION generate_user_id()
RETURNS TEXT AS $$
BEGIN
  RETURN 'user_' || encode(gen_random_bytes(16), 'hex');
END;
$$ LANGUAGE plpgsql;

-- Comments for documentation
COMMENT ON TABLE users IS 'User profiles and authentication data';
COMMENT ON TABLE ride_history IS 'Historical ride comparison and booking data';
COMMENT ON COLUMN users.preferences IS 'User preferences stored as JSONB with default sorting, providers, etc.';
COMMENT ON COLUMN users.saved_locations IS 'Array of saved locations stored as JSONB';
COMMENT ON COLUMN ride_history.comparison_results IS 'Array of ride options compared during the request';
COMMENT ON COLUMN ride_history.pickup_location IS 'Pickup location with latitude, longitude, and address';
COMMENT ON COLUMN ride_history.destination IS 'Destination location with latitude, longitude, and address';