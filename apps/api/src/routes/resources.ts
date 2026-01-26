import { Router } from 'express';
import { prisma } from '../index.js';
import { requireRole, requireTenantAccess } from '../middleware/auth.js';

export const resourceRouter: Router = Router();

// Get all resources (admin sees all, tenant users see their own)
resourceRouter.get('/', async (req, res) => {
  try {
    const where = req.user?.role === 'ADMIN'
      ? {}
      : { tenantId: req.user?.tenantId };

    const resources = await prisma.resource.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        tenant: {
          select: { name: true },
        },
      },
    });

    res.json(resources);
  } catch (error) {
    console.error('Failed to list resources:', error);
    res.status(500).json({ error: 'Failed to list resources' });
  }
});

// Get resources for a specific tenant
resourceRouter.get('/tenant/:tenantId', requireTenantAccess, async (req, res) => {
  try {
    const resources = await prisma.resource.findMany({
      where: { tenantId: req.params.tenantId as string },
      orderBy: { type: 'asc' },
    });

    res.json(resources);
  } catch (error) {
    console.error('Failed to get tenant resources:', error);
    res.status(500).json({ error: 'Failed to get tenant resources' });
  }
});

// Get single resource
resourceRouter.get('/:id', async (req, res) => {
  try {
    const resource = await prisma.resource.findUnique({
      where: { id: req.params.id },
      include: {
        tenant: {
          select: { id: true, name: true },
        },
      },
    });

    if (!resource) {
      return res.status(404).json({ error: 'Resource not found' });
    }

    // Check access
    if (req.user?.role !== 'ADMIN' && req.user?.tenantId !== resource.tenantId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(resource);
  } catch (error) {
    console.error('Failed to get resource:', error);
    res.status(500).json({ error: 'Failed to get resource' });
  }
});

// Update resource status (internal use, called by provisioner)
resourceRouter.patch('/:id', requireRole('ADMIN'), async (req, res) => {
  try {
    const { status, metadata, ipAddress, vmId, proxmoxVmName } = req.body;

    const resource = await prisma.resource.update({
      where: { id: req.params.id as string },
      data: {
        ...(status && { status }),
        ...(metadata && { metadata }),
        ...(ipAddress && { ipAddress }),
        ...(vmId !== undefined && { vmId }),
        ...(proxmoxVmName && { proxmoxVmName }),
      },
    });

    res.json(resource);
  } catch (error) {
    console.error('Failed to update resource:', error);
    res.status(500).json({ error: 'Failed to update resource' });
  }
});

// Get resource summary statistics
resourceRouter.get('/stats/summary', requireRole('ADMIN'), async (_req, res) => {
  try {
    const [total, byStatus, byType] = await Promise.all([
      prisma.resource.count(),
      prisma.resource.groupBy({
        by: ['status'],
        _count: true,
      }),
      prisma.resource.groupBy({
        by: ['type'],
        _count: true,
      }),
    ]);

    res.json({
      total,
      byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count])),
      byType: Object.fromEntries(byType.map((t) => [t.type, t._count])),
    });
  } catch (error) {
    console.error('Failed to get resource stats:', error);
    res.status(500).json({ error: 'Failed to get resource stats' });
  }
});
