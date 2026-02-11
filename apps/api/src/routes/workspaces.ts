import { Router, Request, Response } from 'express';
import { prisma } from '../index.js';
import { requireRole } from '../middleware/auth.js';
import { auditRequest } from '../services/audit.js';
import { getWorkspaceProvisioner } from '../services/workspace-provisioner.js';
import { provisioningQueue } from '../queue/index.js';

export const workspaceRouter: Router = Router();

/**
 * GET / — List workspaces (admin: all, owner: own)
 */
workspaceRouter.get('/', async (req: Request, res: Response) => {
  try {
    const isAdmin = req.user!.role === 'ADMIN';

    const where: Record<string, unknown> = {};
    if (!isAdmin) {
      where.ownerId = req.user!.userId;
    }

    const workspaces = await prisma.workspace.findMany({
      where,
      include: {
        sharedDatabase: {
          select: { id: true, name: true, hostname: true, ordsBaseUrl: true },
        },
        owner: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(workspaces);
  } catch (error) {
    console.error('Failed to list workspaces:', error);
    res.status(500).json({ error: 'Failed to list workspaces' });
  }
});

/**
 * GET /:id — Workspace details
 */
workspaceRouter.get('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const workspace = await prisma.workspace.findUnique({
      where: { id },
      include: {
        sharedDatabase: {
          select: { id: true, name: true, hostname: true, ordsBaseUrl: true, port: true },
        },
        owner: { select: { id: true, name: true, email: true } },
        request: true,
      },
    });

    if (!workspace) {
      return res.status(404).json({ error: 'Workspace not found' });
    }

    // Non-admins can only see their own
    if (req.user!.role !== 'ADMIN' && workspace.ownerId !== req.user!.userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(workspace);
  } catch (error) {
    console.error('Failed to get workspace:', error);
    res.status(500).json({ error: 'Failed to get workspace' });
  }
});

/**
 * GET /:id/access — Get ORDS access URL
 */
workspaceRouter.get('/:id/access', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const workspace = await prisma.workspace.findUnique({
      where: { id },
      include: {
        sharedDatabase: { select: { ordsBaseUrl: true } },
      },
    });

    if (!workspace) {
      return res.status(404).json({ error: 'Workspace not found' });
    }

    if (req.user!.role !== 'ADMIN' && workspace.ownerId !== req.user!.userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const ordsBase = workspace.sharedDatabase.ordsBaseUrl;
    const pathUrl = ordsBase ? `${ordsBase}/${workspace.name.toLowerCase()}` : null;
    const subdomainUrl = workspace.customSubdomain
      ? `https://${workspace.customSubdomain}.apex.armands.dev`
      : null;

    res.json({
      pathUrl,
      subdomainUrl,
      preferredUrl: subdomainUrl || pathUrl,
    });
  } catch (error) {
    console.error('Failed to get access URL:', error);
    res.status(500).json({ error: 'Failed to get access URL' });
  }
});

/**
 * POST /:id/suspend — Admin suspends a workspace
 */
workspaceRouter.post(
  '/:id/suspend',
  requireRole('ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const id = req.params.id as string;
      const workspace = await prisma.workspace.findUnique({
        where: { id },
      });

      if (!workspace) {
        return res.status(404).json({ error: 'Workspace not found' });
      }

      if (workspace.status !== 'ACTIVE') {
        return res.status(409).json({ error: `Cannot suspend workspace in ${workspace.status} status` });
      }

      const provisioner = getWorkspaceProvisioner();
      await provisioner.suspend(workspace.id);

      await auditRequest(req, {
        action: 'WORKSPACE_SUSPENDED',
        resource: 'workspace',
        resourceId: workspace.id,
        details: { name: workspace.name },
      });

      res.json({ message: 'Workspace suspended' });
    } catch (error) {
      console.error('Failed to suspend workspace:', error);
      res.status(500).json({ error: 'Failed to suspend workspace' });
    }
  }
);

/**
 * POST /:id/activate — Admin activates a suspended workspace
 */
workspaceRouter.post(
  '/:id/activate',
  requireRole('ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const id = req.params.id as string;
      const workspace = await prisma.workspace.findUnique({
        where: { id },
      });

      if (!workspace) {
        return res.status(404).json({ error: 'Workspace not found' });
      }

      if (workspace.status !== 'SUSPENDED') {
        return res.status(409).json({ error: `Cannot activate workspace in ${workspace.status} status` });
      }

      const provisioner = getWorkspaceProvisioner();
      await provisioner.activate(workspace.id);

      await auditRequest(req, {
        action: 'WORKSPACE_ACTIVATED',
        resource: 'workspace',
        resourceId: workspace.id,
        details: { name: workspace.name },
      });

      res.json({ message: 'Workspace activated' });
    } catch (error) {
      console.error('Failed to activate workspace:', error);
      res.status(500).json({ error: 'Failed to activate workspace' });
    }
  }
);

/**
 * DELETE /:id — Enqueue workspace destruction
 */
workspaceRouter.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const workspace = await prisma.workspace.findUnique({
      where: { id },
    });

    if (!workspace) {
      return res.status(404).json({ error: 'Workspace not found' });
    }

    // Owner or admin can destroy
    if (req.user!.role !== 'ADMIN' && workspace.ownerId !== req.user!.userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    if (['DESTROYING', 'DESTROYED'].includes(workspace.status)) {
      return res.status(409).json({ error: `Workspace is already ${workspace.status}` });
    }

    // Update status
    await prisma.workspace.update({
      where: { id: workspace.id },
      data: { status: 'DESTROYING' },
    });

    // Create destruction job
    const job = await prisma.job.create({
      data: {
        type: 'WORKSPACE_DESTROY',
        status: 'PENDING',
        workspaceId: workspace.id,
        input: { workspaceId: workspace.id },
      },
    });

    // Enqueue
    await provisioningQueue.add('WORKSPACE_DESTROY', {
      jobId: job.id,
      tenantId: '',
      type: 'WORKSPACE_DESTROY',
      input: { workspaceId: workspace.id },
    });

    await prisma.job.update({
      where: { id: job.id },
      data: { status: 'QUEUED' },
    });

    await auditRequest(req, {
      action: 'WORKSPACE_DESTROYED',
      resource: 'workspace',
      resourceId: workspace.id,
      details: { name: workspace.name, jobId: job.id },
    });

    res.json({ message: 'Workspace destruction queued', jobId: job.id });
  } catch (error) {
    console.error('Failed to destroy workspace:', error);
    res.status(500).json({ error: 'Failed to destroy workspace' });
  }
});

/**
 * PATCH /:id/subdomain — Set custom subdomain
 */
workspaceRouter.patch('/:id/subdomain', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const { subdomain } = req.body;

    const workspace = await prisma.workspace.findUnique({
      where: { id },
    });

    if (!workspace) {
      return res.status(404).json({ error: 'Workspace not found' });
    }

    if (req.user!.role !== 'ADMIN' && workspace.ownerId !== req.user!.userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Validate subdomain format
    if (subdomain && !/^[a-z][a-z0-9-]{2,29}$/.test(subdomain)) {
      return res.status(400).json({ error: 'Invalid subdomain format' });
    }

    // Check uniqueness
    if (subdomain) {
      const existing = await prisma.workspace.findUnique({
        where: { customSubdomain: subdomain },
      });
      if (existing && existing.id !== workspace.id) {
        return res.status(409).json({ error: 'Subdomain already taken' });
      }
    }

    const updated = await prisma.workspace.update({
      where: { id: workspace.id },
      data: { customSubdomain: subdomain || null },
    });

    await auditRequest(req, {
      action: 'WORKSPACE_UPDATED',
      resource: 'workspace',
      resourceId: workspace.id,
      details: { name: workspace.name, subdomain: subdomain || null },
    });

    res.json(updated);
  } catch (error) {
    console.error('Failed to update subdomain:', error);
    res.status(500).json({ error: 'Failed to update subdomain' });
  }
});
