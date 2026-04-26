import { createClient, RedisClientType } from 'redis';
import { config } from './config';
import { logger } from '../utils/logger';

let redisClient: RedisClientType;

export async function connectRedis(): Promise<void> {
  try {
    redisClient = createClient({
      socket: {
        host: config.redis.host,
        port: config.redis.port,
      },
      password: config.redis.password,
    });

    redisClient.on('error', (error) => {
      logger.error('Redis connection error', { error });
    });

    redisClient.on('connect', () => {
      logger.info('Connected to Redis', {
        host: config.redis.host,
        port: config.redis.port,
      });
    });

    redisClient.on('ready', () => {
      logger.info('Redis client ready');
    });

    redisClient.on('end', () => {
      logger.warn('Redis connection ended');
    });

    await redisClient.connect();
  } catch (error) {
    logger.error('Failed to connect to Redis', { error });
    
    // In development/test, allow the server to start without Redis
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
      logger.warn('Continuing without Redis connection in development mode');
      return;
    }
    
    throw error;
  }
}

export async function disconnectRedis(): Promise<void> {
  try {
    if (redisClient) {
      await redisClient.quit();
      logger.info('Disconnected from Redis');
    }
  } catch (error) {
    logger.error('Error disconnecting from Redis', { error });
    throw error;
  }
}

export function getRedisClient(): RedisClientType {
  if (!redisClient) {
    // In development/test, return a mock client or throw a more graceful error
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
      logger.warn('Redis client not available, operations will be skipped');
      // Return a mock client that does nothing
      return {
        get: async () => null,
        set: async () => 'OK',
        setEx: async () => 'OK',
        del: async () => 0,
        keys: async () => [],
        ping: async () => 'PONG',
        flushAll: async () => 'OK',
      } as any;
    }
    throw new Error('Redis client not initialized. Call connectRedis() first.');
  }
  return redisClient;
}