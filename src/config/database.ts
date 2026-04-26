import { initializeSupabase, testSupabaseConnection } from './supabase';
import { logger } from '../utils/logger';

export async function connectDatabase(): Promise<void> {
  try {
    // Initialize Supabase clients
    initializeSupabase();
    
    // Test the connection
    const isConnected = await testSupabaseConnection();
    
    if (!isConnected) {
      throw new Error('Failed to connect to Supabase');
    }

    logger.info('Connected to Supabase successfully', {
      environment: process.env.NODE_ENV || 'development',
    });

  } catch (error) {
    logger.error('Failed to connect to Supabase', { error });
    
    // In development/test, allow the server to start without Supabase
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
      logger.warn('Continuing without Supabase connection in development mode');
      return;
    }
    
    throw error;
  }
}

export async function disconnectDatabase(): Promise<void> {
  try {
    // Supabase doesn't require explicit disconnection like MongoDB
    // The client connections are managed automatically
    logger.info('Supabase connection cleanup completed');
  } catch (error) {
    logger.error('Error during Supabase cleanup', { error });
    throw error;
  }
}