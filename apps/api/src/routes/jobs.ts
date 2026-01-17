import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../index.js';
import { provisioningQueue } from '../queue/index.js';

export const jobRouter = Router();

const createJobSchema = z.object({
  tenantId: z.string(),
  type: z.enum([
    'PROVISION_FULL',
    'PROVISION_DB',
    'PROVISION_WEB',
    'PROVISION_PROXY',
    'DESTROY',
    'UPDATE_SECRETS',
    'BACKUP',
    'RESTORE',
  ]),
  input: z.record(z.unknown()).optional(),
});

// List jobs (optionally filter by tenant)
jobRouter.get('/', async (req, res) => {
  try {
    const { tenantId, status } = req.query;

    const jobs = await prisma.job.findMany({
      where: {
        ...(tenantId && { tenantId: String(tenantId) }),
        ...(status && { status: String(status) as any }),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        tenant: {
          select: { name: true, email: true },
        },
      },
    });

    res.json(jobs);
  } catch (error) {
    console.error('Failed to list jobs:', error);
    res.status(500).json({ error: 'Failed to list jobs' });
  }
});

// Get single job with logs
jobRouter.get('/:id', async (req, res) => {
  try {
    const job = await prisma.job.findUnique({
      where: { id: req.params.id },
      include: {
        tenant: true,
        logs: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    res.json(job);
  } catch (error) {
    console.error('Failed to get job:', error);
    res.status(500).json({ error: 'Failed to get job' });
  }
});

// Create and queue a new job
jobRouter.post('/', async (req, res) => {
  try {
    const data = createJobSchema.parse(req.body);

    // Verify tenant exists
    const tenant = await prisma.tenant.findUnique({
      where: { id: data.tenantId },
    });

    if (!tenant) {
      return res.status(400).json({ error: 'Tenant not found' });
    }

    if (tenant.status !== 'ACTIVE' && tenant.status !== 'PENDING') {
      return res.status(400).json({ error: 'Tenant is not active' });
    }

    // Create job in database
    const job = await prisma.job.create({
      data: {
        tenantId: data.tenantId,
        type: data.type,
        input: data.input || {},
        status: 'QUEUED',
      },
    });

    // Add to BullMQ queue
    await provisioningQueue.add(data.type, {
      jobId: job.id,
      tenantId: data.tenantId,
      type: data.type,
      input: data.input,
    });

    res.status(201).json(job);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to create job:', error);
    res.status(500).json({ error: 'Failed to create job' });
  }
});

// Cancel a pending/queued job
jobRouter.post('/:id/cancel', async (req, res) => {
  try {
    const job = await prisma.job.findUnique({
      where: { id: req.params.id },
    });

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    if (!['PENDING', 'QUEUED'].includes(job.status)) {
      return res.status(400).json({ error: 'Job cannot be cancelled' });
    }

    const updated = await prisma.job.update({
      where: { id: req.params.id },
      data: { status: 'CANCELLED' },
    });

    res.json(updated);
  } catch (error) {
    console.error('Failed to cancel job:', error);
    res.status(500).json({ error: 'Failed to cancel job' });
  }
});
