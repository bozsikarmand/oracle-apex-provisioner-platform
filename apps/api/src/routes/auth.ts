import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../index.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import {
  generateAccessToken,
  generateRefreshToken,
  getRefreshTokenExpiry,
} from '../utils/jwt.js';
import { authenticate } from '../middleware/auth.js';
import { audit, getAuditContext } from '../services/audit.js';
import { getOidcService } from '../services/oidc.js';

export const authRouter: Router = Router();

// Get OIDC configuration (public - for login page)
authRouter.get('/oidc/config', async (_req, res) => {
  try {
    const oidcService = getOidcService();
    const config = await oidcService.getPublicConfig();
    res.json(config);
  } catch (error) {
    console.error('Failed to get OIDC config:', error);
    res.json({ enabled: false });
  }
});

// Exchange OIDC token for local session (for SPA flow)
authRouter.post('/oidc/token', async (req, res) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({ error: 'Token is required' });
    }

    const oidcService = getOidcService();
    const isEnabled = await oidcService.isEnabled();

    if (!isEnabled) {
      return res.status(400).json({ error: 'OIDC is not enabled' });
    }

    const oidcUser = await oidcService.verifyToken(token);

    if (!oidcUser) {
      return res.status(401).json({ error: 'Invalid OIDC token' });
    }

    // Map OIDC user to local user or create
    const appRole = oidcService.mapToAppRole(oidcUser.roles);

    // Find or create user based on OIDC subject
    let user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: oidcUser.email },
          { oidcSubject: oidcUser.sub },
        ],
      },
      include: { tenant: true },
    });

    if (!user) {
      // Create new user from OIDC
      user = await prisma.user.create({
        data: {
          email: oidcUser.email,
          name: oidcUser.name,
          oidcSubject: oidcUser.sub,
          role: appRole,
          isActive: true,
        },
        include: { tenant: true },
      });
    } else if (!user.oidcSubject) {
      // Link existing user to OIDC
      user = await prisma.user.update({
        where: { id: user.id },
        data: { oidcSubject: oidcUser.sub },
        include: { tenant: true },
      });
    }

    if (!user || !user.isActive) {
      return res.status(401).json({ error: 'Account is disabled' });
    }

    // Generate local tokens
    const accessToken = generateAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId || undefined,
    });

    const refreshToken = generateRefreshToken();

    // Store refresh token
    await prisma.session.create({
      data: {
        userId: user.id,
        refreshToken,
        expiresAt: getRefreshTokenExpiry(),
        userAgent: req.headers['user-agent'],
        ipAddress: req.ip,
      },
    });

    // Log OIDC login
    await audit({
      userId: user.id,
      userEmail: user.email,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    }, {
      action: 'LOGIN',
      resource: 'auth',
      resourceId: user.id,
      details: { method: 'oidc' },
    });

    res.json({
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
        tenantName: user.tenant?.name,
      },
    });
  } catch (error) {
    console.error('OIDC token exchange failed:', error);
    res.status(500).json({ error: 'OIDC authentication failed' });
  }
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

// Register new user (admin only, or first user becomes admin)
authRouter.post('/register', async (req, res) => {
  try {
    const data = registerSchema.parse(req.body);

    // Check if this is the first user (becomes admin)
    const userCount = await prisma.user.count();
    const isFirstUser = userCount === 0;

    // Check if email already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: data.email },
    });

    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    // Hash password
    const hashedPassword = await hashPassword(data.password);

    // Create user
    const user = await prisma.user.create({
      data: {
        email: data.email,
        password: hashedPassword,
        name: data.name,
        role: isFirstUser ? 'ADMIN' : 'WORKSPACE_OWNER',
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
      },
    });

    res.status(201).json({
      message: isFirstUser ? 'Admin user created' : 'User created',
      user,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Registration failed:', error);
    res.status(500).json({ error: 'Registration failed' });
  }
});

// Login
authRouter.post('/login', async (req, res) => {
  try {
    const data = loginSchema.parse(req.body);

    // Find user
    const user = await prisma.user.findUnique({
      where: { email: data.email },
      include: { tenant: true },
    });

    const auditContext = {
      ...getAuditContext(req),
      userEmail: data.email,
    };

    if (!user) {
      await audit(auditContext, {
        action: 'LOGIN_FAILED',
        resource: 'auth',
        details: { reason: 'User not found' },
        success: false,
      });
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (!user.isActive) {
      await audit({ ...auditContext, userId: user.id }, {
        action: 'LOGIN_FAILED',
        resource: 'auth',
        details: { reason: 'Account disabled' },
        success: false,
      });
      return res.status(401).json({ error: 'Account is disabled' });
    }

    // Check if user has a password (OIDC-only users don't)
    if (!user.password) {
      await audit({ ...auditContext, userId: user.id }, {
        action: 'LOGIN_FAILED',
        resource: 'auth',
        details: { reason: 'OIDC-only account' },
        success: false,
      });
      return res.status(401).json({ error: 'Please use SSO to sign in' });
    }

    // Verify password
    const isValid = await verifyPassword(user.password, data.password);
    if (!isValid) {
      await audit({ ...auditContext, userId: user.id }, {
        action: 'LOGIN_FAILED',
        resource: 'auth',
        details: { reason: 'Invalid password' },
        success: false,
      });
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate tokens
    const accessToken = generateAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId || undefined,
    });

    const refreshToken = generateRefreshToken();

    // Store refresh token
    await prisma.session.create({
      data: {
        userId: user.id,
        refreshToken,
        expiresAt: getRefreshTokenExpiry(),
        userAgent: req.headers['user-agent'],
        ipAddress: req.ip,
      },
    });

    // Log successful login
    await audit({ ...auditContext, userId: user.id }, {
      action: 'LOGIN',
      resource: 'auth',
      resourceId: user.id,
    });

    res.json({
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
        tenantName: user.tenant?.name,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Login failed:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Refresh token
authRouter.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({ error: 'Refresh token required' });
    }

    // Find session
    const session = await prisma.session.findUnique({
      where: { refreshToken },
      include: {
        user: {
          include: { tenant: true },
        },
      },
    });

    if (!session) {
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    if (session.expiresAt < new Date()) {
      // Clean up expired session
      await prisma.session.delete({ where: { id: session.id } });
      return res.status(401).json({ error: 'Refresh token expired' });
    }

    if (!session.user.isActive) {
      return res.status(401).json({ error: 'Account is disabled' });
    }

    // Generate new access token
    const accessToken = generateAccessToken({
      userId: session.user.id,
      email: session.user.email,
      role: session.user.role,
      tenantId: session.user.tenantId || undefined,
    });

    // Optionally rotate refresh token
    const newRefreshToken = generateRefreshToken();
    await prisma.session.update({
      where: { id: session.id },
      data: {
        refreshToken: newRefreshToken,
        expiresAt: getRefreshTokenExpiry(),
      },
    });

    res.json({
      accessToken,
      refreshToken: newRefreshToken,
    });
  } catch (error) {
    console.error('Token refresh failed:', error);
    res.status(500).json({ error: 'Token refresh failed' });
  }
});

// Logout
authRouter.post('/logout', authenticate, async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (refreshToken) {
      // Delete specific session
      await prisma.session.deleteMany({
        where: {
          refreshToken,
          userId: req.user!.userId,
        },
      });
    } else {
      // Delete all sessions for user
      await prisma.session.deleteMany({
        where: { userId: req.user!.userId },
      });
    }

    // Log logout
    await audit(getAuditContext(req), {
      action: 'LOGOUT',
      resource: 'auth',
      resourceId: req.user!.userId,
    });

    res.json({ message: 'Logged out successfully' });
  } catch (error) {
    console.error('Logout failed:', error);
    res.status(500).json({ error: 'Logout failed' });
  }
});

// Get current user
authRouter.get('/me', authenticate, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tenantId: true,
        tenant: {
          select: {
            id: true,
            name: true,
            status: true,
          },
        },
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('Failed to get user:', error);
    res.status(500).json({ error: 'Failed to get user' });
  }
});

// Change password
authRouter.post('/change-password', authenticate, async (req, res) => {
  try {
    const schema = z.object({
      currentPassword: z.string(),
      newPassword: z.string().min(8),
    });

    const { currentPassword, newPassword } = schema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check if user has a password (OIDC-only users don't)
    if (!user.password) {
      return res.status(400).json({ error: 'Cannot change password for SSO accounts' });
    }

    // Verify current password
    const isValid = await verifyPassword(user.password, currentPassword);
    if (!isValid) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    // Hash and update new password
    const hashedPassword = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword },
    });

    // Invalidate all other sessions
    await prisma.session.deleteMany({
      where: { userId: user.id },
    });

    // Log password change
    await audit(getAuditContext(req), {
      action: 'PASSWORD_CHANGED',
      resource: 'user',
      resourceId: user.id,
    });

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Password change failed:', error);
    res.status(500).json({ error: 'Password change failed' });
  }
});
