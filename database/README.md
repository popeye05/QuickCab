# QuickCab Database Setup (Supabase)

This document provides instructions for setting up the QuickCab database using Supabase.

## Prerequisites

1. A Supabase account (sign up at https://supabase.com)
2. A new Supabase project created

## Setup Instructions

### 1. Create a New Supabase Project

1. Go to https://supabase.com and sign in
2. Click "New Project"
3. Choose your organization
4. Enter project name: `quickcab`
5. Enter a secure database password
6. Choose a region close to your users
7. Click "Create new project"

### 2. Run the Database Schema

1. In your Supabase dashboard, go to the SQL Editor
2. Copy the contents of `database/schema.sql`
3. Paste it into the SQL Editor
4. Click "Run" to execute the schema

### 3. Configure Environment Variables

Add the following environment variables to your `.env` file:

```env
# Supabase Configuration
SUPABASE_URL=your_supabase_project_url
SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# Remove these MongoDB variables (no longer needed)
# MONGODB_URI=
# MONGODB_TEST_URI=
```

You can find these values in your Supabase project settings:
- Go to Settings > API
- Copy the Project URL for `SUPABASE_URL`
- Copy the `anon` `public` key for `SUPABASE_ANON_KEY`
- Copy the `service_role` `secret` key for `SUPABASE_SERVICE_ROLE_KEY`

### 4. Verify Setup

Run the application and check the logs to ensure Supabase connection is successful:

```bash
npm run dev
```

You should see a log message: "Connected to Supabase successfully"

## Database Schema Overview

### Tables

#### `users`
- Stores user profiles, authentication data, preferences, and saved locations
- Uses JSONB columns for flexible preference and location storage
- Includes Row Level Security (RLS) policies

#### `ride_history`
- Stores historical ride comparison and booking data
- Links to users via `user_id` foreign key
- Uses JSONB for flexible comparison results storage

### Security Features

- **Row Level Security (RLS)**: Users can only access their own data
- **Data Validation**: Constraints for email format, phone numbers, and data limits
- **JSON Schema Validation**: Ensures proper structure for JSONB columns

### Indexes

Performance indexes are created on:
- `users.email`
- `users.user_id`
- `users.created_at`
- `ride_history.user_id`
- `ride_history.created_at`
- `ride_history.request_id`

## Migration from MongoDB

If you're migrating from MongoDB:

1. Export your existing user data from MongoDB
2. Transform the data to match the new Supabase schema
3. Import the data using Supabase's import tools or SQL INSERT statements
4. Update your application code to use the new User model
5. Test all authentication and user management functionality

## Development vs Production

### Development
- Use the same Supabase project for development
- Consider creating a separate "development" table prefix if needed

### Production
- Create a separate Supabase project for production
- Use different environment variables for production
- Enable additional security features in Supabase dashboard
- Set up database backups and monitoring

## Troubleshooting

### Connection Issues
- Verify your Supabase URL and keys are correct
- Check that your IP is allowed (Supabase allows all IPs by default)
- Ensure your Supabase project is not paused

### Schema Issues
- If schema creation fails, check the SQL Editor for error messages
- Ensure you have the necessary permissions
- Try running the schema in smaller chunks if needed

### RLS Issues
- If you get permission errors, check that RLS policies are correctly set up
- Verify that your service role key is being used for admin operations
- Check that user authentication is working properly

## Useful Supabase Features

### Dashboard
- Real-time database monitoring
- Query performance insights
- User management
- API logs

### Extensions
- PostgREST API (automatically generated)
- Real-time subscriptions
- Edge functions
- Storage for file uploads

### Security
- Built-in authentication (optional, we use custom JWT)
- Row Level Security
- SSL connections
- Audit logs