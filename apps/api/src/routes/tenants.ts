import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../index.js';
import { requireRole, requireTenantAccess } from '../middleware/auth.js';
import {
  validateTenantConfig,
  suggestNetworkPrefix,
  suggestVmIdOffset,
} from '../utils/validation.js';
import {
  getSecretProvider,
  isProviderAvailable,
  getAvailableProviders,
} from '../services/secrets/index.js';
import { auditRequest } from '../services/audit.js';

export const tenantRouter: Router = Router();

const createTenantSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  secretProvider: z.enum(['bitwarden', 'vault', 'aws', 'azure', 'gcp', '1password', 'doppler']).default('bitwarden'),
  proxmoxNode: z.string().default('pve'),
  networkPrefix: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/).default('192.168.100'),
  vmIdOffset: z.number().int().min(100).max(9000).default(100),
});

// List all tenants (admin sees all, tenant users see their own)
tenantRouter.get('/', async (req, res) => {
  try {
    const where = req.user?.role === 'ADMIN'
      ? {}
      : { id: req.user?.tenantId };

    const tenants = await prisma.tenant.findMany({
      where,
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

// Get single tenant (with access control)
tenantRouter.get('/:id', requireTenantAccess, async (req, res) => {
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: req.params.id as string },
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

// Get available secret providers
tenantRouter.get('/providers', requireRole('ADMIN'), async (_req, res) => {
  try {
    const available = getAvailableProviders();
    const all = ['bitwarden', 'vault', 'aws', 'azure', 'gcp', '1password', 'doppler'];

    res.json({
      available,
      all: all.map((name) => ({
        name,
        configured: available.includes(name),
      })),
    });
  } catch (error) {
    console.error('Failed to list providers:', error);
    res.status(500).json({ error: 'Failed to list providers' });
  }
});

// Get suggested configuration for new tenant
tenantRouter.get('/suggest/config', requireRole('ADMIN'), async (req, res) => {
  try {
    const proxmoxNode = (req.query.proxmoxNode as string) || 'pve';

    const [networkPrefix, vmIdOffset] = await Promise.all([
      suggestNetworkPrefix(),
      suggestVmIdOffset(proxmoxNode),
    ]);

    res.json({
      networkPrefix,
      vmIdOffset,
      proxmoxNode,
    });
  } catch (error) {
    console.error('Failed to suggest config:', error);
    res.status(500).json({ error: 'Failed to suggest configuration' });
  }
});

// Create tenant (admin only)
tenantRouter.post('/', requireRole('ADMIN'), async (req, res) => {
  try {
    const data = createTenantSchema.parse(req.body);

    // Check if secret provider is available
    if (!isProviderAvailable(data.secretProvider)) {
      return res.status(400).json({
        error: `Secret provider "${data.secretProvider}" is not configured`,
        availableProviders: getAvailableProviders(),
      });
    }

    // Validate network prefix and VM ID offset
    const validation = await validateTenantConfig({
      networkPrefix: data.networkPrefix,
      vmIdOffset: data.vmIdOffset,
      proxmoxNode: data.proxmoxNode,
    });

    if (!validation.valid) {
      return res.status(400).json({
        error: 'Configuration conflict',
        details: validation.errors,
      });
    }

    // Create tenant first
    const tenant = await prisma.tenant.create({
      data,
    });

    // Create secret project for the tenant
    try {
      const provider = getSecretProvider(data.secretProvider);
      const project = await provider.createProject(tenant.id, tenant.name);

      // Update tenant with project ID
      await prisma.tenant.update({
        where: { id: tenant.id },
        data: { secretProjectId: project.id },
      });

      // Initialize secrets
      await provider.initializeTenantSecrets(project.id, {
        tenantName: tenant.name,
      });

      // Activate tenant
      const updatedTenant = await prisma.tenant.update({
        where: { id: tenant.id },
        data: { status: 'ACTIVE', secretProjectId: project.id },
      });

      // Audit log
      await auditRequest(req, {
        action: 'TENANT_CREATED',
        resource: 'tenant',
        resourceId: tenant.id,
        details: { name: tenant.name, email: tenant.email },
      });

      res.status(201).json(updatedTenant);
    } catch (secretError) {
      // Rollback tenant creation if secret setup fails
      await prisma.tenant.delete({ where: { id: tenant.id } });
      throw secretError;
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to create tenant:', error);
    res.status(500).json({
      error: 'Failed to create tenant',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// Update tenant (admin only)
tenantRouter.patch('/:id', requireRole('ADMIN'), async (req, res) => {
  try {
    const data = createTenantSchema.partial().parse(req.body);

    // Get existing tenant for validation
    const existingTenant = await prisma.tenant.findUnique({
      where: { id: req.params.id as string },
    });

    if (!existingTenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    // Validate if network/VM config is changing
    if (data.networkPrefix || data.vmIdOffset || data.proxmoxNode) {
      const validation = await validateTenantConfig(
        {
          networkPrefix: data.networkPrefix || existingTenant.networkPrefix,
          vmIdOffset: data.vmIdOffset || existingTenant.vmIdOffset,
          proxmoxNode: data.proxmoxNode || existingTenant.proxmoxNode,
        },
        req.params.id as string
      );

      if (!validation.valid) {
        return res.status(400).json({
          error: 'Configuration conflict',
          details: validation.errors,
        });
      }
    }

    const tenant = await prisma.tenant.update({
      where: { id: req.params.id as string },
      data,
    });

    // Audit log
    await auditRequest(req, {
      action: 'TENANT_UPDATED',
      resource: 'tenant',
      resourceId: tenant.id,
      details: data,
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

// Delete tenant (admin only)
tenantRouter.delete('/:id', requireRole('ADMIN'), async (req, res) => {
  try {
    const tenantId = req.params.id as string;
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { status: 'DELETED' },
    });

    // Audit log
    await auditRequest(req, {
      action: 'TENANT_DELETED',
      resource: 'tenant',
      resourceId: tenantId,
    });

    res.status(204).send();
  } catch (error) {
    console.error('Failed to delete tenant:', error);
    res.status(500).json({ error: 'Failed to delete tenant' });
  }
});
