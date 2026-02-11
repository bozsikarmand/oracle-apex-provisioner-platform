import { Router, Request, Response } from 'express';
import { prisma } from '../index.js';
import { requireAdmin } from '../middleware/auth.js';
import { auditRequest } from '../services/audit.js';
import { getSharedDatabaseService } from '../services/shared-database.js';
import { CreateSharedDatabaseSchema, UpdateSharedDatabaseSchema } from '@apex-provisioner/shared';

export const sharedDatabaseRouter: Router = Router();

// All routes require admin
sharedDatabaseRouter.use(requireAdmin);

/**
 * GET / — List all shared databases
 */
sharedDatabaseRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const databases = await prisma.sharedDatabase.findMany({
      include: {
        _count: {
          select: { workspaces: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(databases);
  } catch (error) {
    console.error('Failed to list shared databases:', error);
    res.status(500).json({ error: 'Failed to list shared databases' });
  }
});

/**
 * GET /:id — Get shared database details with workspaces
 */
sharedDatabaseRouter.get('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const db = await prisma.sharedDatabase.findUnique({
      where: { id },
      include: {
        workspaces: {
          include: {
            owner: { select: { id: true, name: true, email: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        _count: { select: { workspaces: true } },
      },
    });

    if (!db) {
      return res.status(404).json({ error: 'Shared database not found' });
    }

    res.json(db);
  } catch (error) {
    console.error('Failed to get shared database:', error);
    res.status(500).json({ error: 'Failed to get shared database' });
  }
});

/**
 * POST / — Register a new shared database
 */
sharedDatabaseRouter.post('/', async (req: Request, res: Response) => {
  try {
    const data = CreateSharedDatabaseSchema.parse(req.body);
    const { sysPassword, ...dbData } = data;

    // Create the DB record
    const db = await prisma.sharedDatabase.create({
      data: dbData,
    });

    // Store SYS password in secret provider
    const dbService = getSharedDatabaseService();
    await dbService.storeCredentials(db.id, sysPassword, db.secretProvider);

    await auditRequest(req, {
      action: 'SHARED_DB_CREATED',
      resource: 'shared_database',
      resourceId: db.id,
      details: { name: db.name, hostname: db.hostname },
    });

    res.status(201).json(db);
  } catch (error) {
    if (error instanceof Error && error.name === 'ZodError') {
      return res.status(400).json({ error: 'Validation failed', details: error });
    }
    console.error('Failed to create shared database:', error);
    res.status(500).json({ error: 'Failed to create shared database' });
  }
});

/**
 * PATCH /:id — Update shared database configuration
 */
sharedDatabaseRouter.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const data = UpdateSharedDatabaseSchema.parse(req.body);

    const db = await prisma.sharedDatabase.findUnique({
      where: { id },
    });

    if (!db) {
      return res.status(404).json({ error: 'Shared database not found' });
    }

    const updated = await prisma.sharedDatabase.update({
      where: { id },
      data,
    });

    await auditRequest(req, {
      action: 'SHARED_DB_UPDATED',
      resource: 'shared_database',
      resourceId: db.id,
      details: data,
    });

    res.json(updated);
  } catch (error) {
    if (error instanceof Error && error.name === 'ZodError') {
      return res.status(400).json({ error: 'Validation failed', details: error });
    }
    console.error('Failed to update shared database:', error);
    res.status(500).json({ error: 'Failed to update shared database' });
  }
});

/**
 * DELETE /:id — Deactivate shared database (fails if active workspaces)
 */
sharedDatabaseRouter.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;

    const db = await prisma.sharedDatabase.findUnique({
      where: { id },
    });

    if (!db) {
      return res.status(404).json({ error: 'Shared database not found' });
    }

    // Count active workspaces separately
    const activeCount = await prisma.workspace.count({
      where: {
        sharedDatabaseId: id,
        status: { not: 'DESTROYED' },
      },
    });

    if (activeCount > 0) {
      return res.status(409).json({
        error: `Cannot delete: ${activeCount} active workspace(s) remain`,
      });
    }

    await prisma.sharedDatabase.delete({
      where: { id },
    });

    await auditRequest(req, {
      action: 'SHARED_DB_DELETED',
      resource: 'shared_database',
      resourceId: db.id,
      details: { name: db.name },
    });

    res.json({ message: 'Shared database deleted' });
  } catch (error) {
    console.error('Failed to delete shared database:', error);
    res.status(500).json({ error: 'Failed to delete shared database' });
  }
});

/**
 * POST /:id/validate — Test Oracle connection
 */
sharedDatabaseRouter.post('/:id/validate', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const dbService = getSharedDatabaseService();
    const result = await dbService.validateConnection(id);

    await auditRequest(req, {
      action: 'SHARED_DB_VALIDATED',
      resource: 'shared_database',
      resourceId: id,
      details: { ...result },
      success: result.success,
      error: result.error,
    });

    res.json(result);
  } catch (error) {
    console.error('Failed to validate shared database:', error);
    res.status(500).json({ error: 'Failed to validate connection' });
  }
});

/**
 * GET /:id/capacity — Get workspace capacity
 */
sharedDatabaseRouter.get('/:id/capacity', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const dbService = getSharedDatabaseService();
    const capacity = await dbService.getCapacity(id);
    res.json(capacity);
  } catch (error) {
    console.error('Failed to get capacity:', error);
    res.status(500).json({ error: 'Failed to get capacity' });
  }
});
