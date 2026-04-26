import express, { Request, Response, NextFunction } from 'express';
import { User } from '../models/User';
import { generateToken, generateRefreshToken, verifyRefreshToken } from '../middleware/auth';
import { CustomError } from '../middleware/errorHandler';
import { logger } from '../utils/logger';
import { AuthResult, TokenPair } from '../types';

const router = express.Router();

// Registration endpoint
router.post('/register', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password, firstName, lastName, phoneNumber } = req.body;

    // Validate required fields
    if (!email || !password || !firstName || !lastName || !phoneNumber) {
      throw new CustomError(
        'Missing required fields: email, password, firstName, lastName, phoneNumber',
        400,
        'MISSING_FIELDS'
      );
    }

    // Validate password strength
    if (password.length < 8) {
      throw new CustomError(
        'Password must be at least 8 characters long',
        400,
        'WEAK_PASSWORD'
      );
    }

    // Check if user already exists
    const existingUser = await User.findByEmail(email);
    if (existingUser) {
      throw new CustomError(
        'User with this email already exists',
        409,
        'USER_EXISTS'
      );
    }

    // Create new user
    const user = new User({
      email,
      firstName,
      lastName,
      phoneNumber,
    });

    // Hash password
    await user.hashPassword(password);

    // Save user to database
    const savedUser = await user.save();

    // Generate tokens
    const accessToken = generateToken({
      userId: savedUser.userId,
      email: savedUser.email,
    });

    const refreshToken = generateRefreshToken({
      userId: savedUser.userId,
      email: savedUser.email,
    });

    logger.info('User registered successfully', {
      userId: savedUser.userId,
      email: savedUser.email,
    });

    const result: AuthResult = {
      success: true,
      user: {
        userId: savedUser.userId,
        email: savedUser.email,
        firstName: savedUser.firstName,
        lastName: savedUser.lastName,
      },
      tokens: {
        accessToken,
        refreshToken,
      },
    };

    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});
// Login endpoint
router.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body;

    // Validate required fields
    if (!email || !password) {
      throw new CustomError(
        'Email and password are required',
        400,
        'MISSING_CREDENTIALS'
      );
    }

    // Find user by email
    const user = await User.findByEmail(email);
    if (!user) {
      throw new CustomError(
        'Invalid email or password',
        401,
        'INVALID_CREDENTIALS'
      );
    }

    // Verify password
    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      logger.warn('Failed login attempt', {
        email,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
      });
      
      throw new CustomError(
        'Invalid email or password',
        401,
        'INVALID_CREDENTIALS'
      );
    }

    // Generate tokens
    const accessToken = generateToken({
      userId: user.userId,
      email: user.email,
    });

    const refreshToken = generateRefreshToken({
      userId: user.userId,
      email: user.email,
    });

    logger.info('User logged in successfully', {
      userId: user.userId,
      email: user.email,
      ip: req.ip,
    });

    const result: AuthResult = {
      success: true,
      user: {
        userId: user.userId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      tokens: {
        accessToken,
        refreshToken,
      },
    };

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

// Refresh token endpoint
router.post('/refresh', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      throw new CustomError(
        'Refresh token is required',
        400,
        'MISSING_REFRESH_TOKEN'
      );
    }

    // Verify refresh token
    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch (error) {
      throw new CustomError(
        'Invalid or expired refresh token',
        401,
        'INVALID_REFRESH_TOKEN'
      );
    }

    // Verify user still exists
    const user = await User.findByUserId(decoded.userId);
    if (!user) {
      throw new CustomError(
        'User not found',
        404,
        'USER_NOT_FOUND'
      );
    }

    // Generate new tokens
    const newAccessToken = generateToken({
      userId: user.userId,
      email: user.email,
    });

    const newRefreshToken = generateRefreshToken({
      userId: user.userId,
      email: user.email,
    });

    logger.info('Tokens refreshed successfully', {
      userId: user.userId,
      email: user.email,
    });

    const result: TokenPair = {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };

    res.status(200).json({
      success: true,
      tokens: result,
    });
  } catch (error) {
    next(error);
  }
});

export default router;