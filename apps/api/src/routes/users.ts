import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../index.js';
import { hashPassword } from '../utils/password.js';
import { requireRole } from '../middleware/auth.js';

export const userRouter: Router = Router();

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(1),
  role: z.enum(['ADMIN', 'TENANT_ADMIN', 'TENANT_USER']).default('TENANT_USER'),
  tenantId: z.string().optional(),
});

const updateUserSchema = z.object({
  email: z.string().email().optional(),
  name: z.string().min(1).optional(),
  role: z.enum(['ADMIN', 'TENANT_ADMIN', 'TENANT_USER']).optional(),
  tenantId: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

// List all users (admin only)
userRouter.get('/', requireRole('ADMIN'), async (_req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tenantId: true,
        tenant: {
          select: { name: true },
        },
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(users);
  } catch (error) {
    console.error('Failed to list users:', error);
    res.status(500).json({ error: 'Failed to list users' });
  }
});

// Get single user (admin only)
userRouter.get('/:id', requireRole('ADMIN'), async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id as string },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tenantId: true,
        tenant: {
          select: { id: true, name: true, status: true },
        },
        isActive: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: { sessions: true },
        },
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

// Create user (admin only)
userRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  try {
    const data = createUserSchema.parse(req.body);

    // Check if email already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: data.email },
    });

    if (existingUser) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    // Validate tenant exists if provided
    if (data.tenantId) {
      const tenant = await prisma.tenant.findUnique({
        where: { id: data.tenantId },
      });
      if (!tenant) {
        return res.status(400).json({ error: 'Tenant not found' });
      }
    }

    // Hash password
    const hashedPassword = await hashPassword(data.password);

    const user = await prisma.user.create({
      data: {
        email: data.email,
        password: hashedPassword,
        name: data.name,
        role: data.role,
        tenantId: data.tenantId,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tenantId: true,
        createdAt: true,
      },
    });

    res.status(201).json(user);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to create user:', error);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

// Update user (admin only)
userRouter.patch('/:id', requireRole('ADMIN'), async (req, res) => {
  try {
    const data = updateUserSchema.parse(req.body);

    // Validate tenant exists if provided
    if (data.tenantId) {
      const tenant = await prisma.tenant.findUnique({
        where: { id: data.tenantId },
      });
      if (!tenant) {
        return res.status(400).json({ error: 'Tenant not found' });
      }
    }

    const user = await prisma.user.update({
      where: { id: req.params.id as string },
      data,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tenantId: true,
        isActive: true,
        updatedAt: true,
      },
    });

    res.json(user);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to update user:', error);
    res.status(500).json({ error: 'Failed to update user' });
  }
});

// Delete user (admin only)
userRouter.delete('/:id', requireRole('ADMIN'), async (req, res) => {
  try {
    const userId = req.params.id as string;
    // Don't allow deleting yourself
    if (userId === req.user?.userId) {
      return res.status(400).json({ error: 'Cannot delete your own account' });
    }

    await prisma.user.delete({
      where: { id: userId },
    });

    res.status(204).send();
  } catch (error) {
    console.error('Failed to delete user:', error);
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

// Reset user password (admin only)
userRouter.post('/:id/reset-password', requireRole('ADMIN'), async (req, res) => {
  try {
    const userId = req.params.id as string;
    const schema = z.object({
      newPassword: z.string().min(8),
    });

    const { newPassword } = schema.parse(req.body);

    const hashedPassword = await hashPassword(newPassword);

    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    // Invalidate all sessions
    await prisma.session.deleteMany({
      where: { userId },
    });

    res.json({ message: 'Password reset successfully' });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to reset password:', error);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});
