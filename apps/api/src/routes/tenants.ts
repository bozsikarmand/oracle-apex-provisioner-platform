import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../index.js';

export const tenantRouter = Router();

const createTenantSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  secretProvider: z.enum(['bitwarden', 'vault', 'aws', 'azure', 'gcp', '1password', 'doppler']).default('bitwarden'),
  proxmoxNode: z.string().default('pve'),
  networkPrefix: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/).default('192.168.100'),
  vmIdOffset: z.number().int().min(100).max(9000).default(100),
});

// List all tenants
tenantRouter.get('/', async (_req, res) => {
  try {
    const tenants = await prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: { jobs: true },
        },
      },
    });
    res.json(tenants);
  } catch (error) {
    console.error('Failed to list tenants:', error);
    res.status(500).json({ error: 'Failed to list tenants' });
  }
});

// Get single tenant
tenantRouter.get('/:id', async (req, res) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.params.id },
      include: {
        jobs: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    if (!tenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    res.json(tenant);
  } catch (error) {
    console.error('Failed to get tenant:', error);
    res.status(500).json({ error: 'Failed to get tenant' });
  }
});

// Create tenant
tenantRouter.post('/', async (req, res) => {
  try {
    const data = createTenantSchema.parse(req.body);

    const tenant = await prisma.tenant.create({
      data,
    });

    res.status(201).json(tenant);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to create tenant:', error);
    res.status(500).json({ error: 'Failed to create tenant' });
  }
});

// Update tenant
tenantRouter.patch('/:id', async (req, res) => {
  try {
    const data = createTenantSchema.partial().parse(req.body);

    const tenant = await prisma.tenant.update({
      where: { id: req.params.id },
      data,
    });

    res.json(tenant);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to update tenant:', error);
    res.status(500).json({ error: 'Failed to update tenant' });
  }
});

// Delete tenant
tenantRouter.delete('/:id', async (req, res) => {
  try {
    await prisma.tenant.update({
      where: { id: req.params.id },
      data: { status: 'DELETED' },
    });

    res.status(204).send();
  } catch (error) {
    console.error('Failed to delete tenant:', error);
    res.status(500).json({ error: 'Failed to delete tenant' });
  }
});
