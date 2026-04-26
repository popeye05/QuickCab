import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { config } from './config';
import { logger } from '../utils/logger';

// Supabase client instances
let supabaseClient: SupabaseClient;
let supabaseServiceClient: SupabaseClient;

export function initializeSupabase(): void {
  try {
    // Client for user operations (with RLS)
    supabaseClient = createClient(
      config.supabase.url,
      config.supabase.anonKey,
      {
        auth: {
          autoRefreshToken: true,
          persistSession: false, // We handle JWT ourselves
        },
      }
    );

    // Service client for admin operations (bypasses RLS)
    supabaseServiceClient = createClient(
      config.supabase.url,
      config.supabase.serviceRoleKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    logger.info('Supabase clients initialized successfully', {
      url: config.supabase.url,
      environment: config.nodeEnv,
    });
  } catch (error) {
    logger.error('Failed to initialize Supabase clients', { error });
    throw error;
  }
}

export function getSupabaseClient(): SupabaseClient {
  if (!supabaseClient) {
    throw new Error('Supabase client not initialized. Call initializeSupabase() first.');
  }
  return supabaseClient;
}

export function getSupabaseServiceClient(): SupabaseClient {
  if (!supabaseServiceClient) {
    throw new Error('Supabase service client not initialized. Call initializeSupabase() first.');
  }
  return supabaseServiceClient;
}

// Test connection function
export async function testSupabaseConnection(): Promise<boolean> {
  try {
    const client = getSupabaseServiceClient();
    const { error } = await client.from('users').select('count').limit(1);
    
    if (error) {
      logger.error('Supabase connection test failed', { error });
      return false;
    }
    
    logger.info('Supabase connection test successful');
    return true;
  } catch (error) {
    logger.error('Supabase connection test error', { error });
    return false;
  }
}