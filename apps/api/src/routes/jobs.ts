import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../index.js';
import { provisioningQueue, cancelRunningJob } from '../queue/index.js';
import { emitJobStatus } from './events.js';
import { auditRequest } from '../services/audit.js';
import { sendJobStatusEmail, isEmailEnabled } from '../services/email.js';

export const jobRouter: Router = Router();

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
        input: (data.input || {}) as Prisma.InputJsonValue,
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

    // Audit log
    await auditRequest(req, {
      action: 'JOB_CREATED',
      resource: 'job',
      resourceId: job.id,
      details: { tenantId: data.tenantId, type: data.type },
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

// Retry a failed or cancelled job
jobRouter.post('/:id/retry', async (req, res) => {
  try {
    const job = await prisma.job.findUnique({
      where: { id: req.params.id },
      include: { tenant: true },
    });

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    if (!['FAILED', 'CANCELLED'].includes(job.status)) {
      return res.status(400).json({ error: 'Only failed or cancelled jobs can be retried' });
    }

    if (job.tenantId && (!job.tenant || job.tenant.status === 'DELETED')) {
      return res.status(400).json({ error: 'Tenant no longer exists' });
    }

    // Create a new job with the same parameters
    const newJob = await prisma.job.create({
      data: {
        tenantId: job.tenantId,
        type: job.type,
        input: job.input || {},
        status: 'QUEUED',
      },
    });

    // Add to BullMQ queue
    await provisioningQueue.add(job.type, {
      jobId: newJob.id,
      tenantId: job.tenantId,
      type: job.type,
      input: job.input,
    });

    // Audit log
    await auditRequest(req, {
      action: 'JOB_CREATED',
      resource: 'job',
      resourceId: newJob.id,
      details: { tenantId: job.tenantId, type: job.type, retryOf: job.id },
    });

    res.status(201).json(newJob);
  } catch (error) {
    console.error('Failed to retry job:', error);
    res.status(500).json({ error: 'Failed to retry job' });
  }
});

// Cancel a job (works for PENDING, QUEUED, and RUNNING jobs)
jobRouter.post('/:id/cancel', async (req, res) => {
  try {
    const job = await prisma.job.findUnique({
      where: { id: req.params.id },
    });

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    if (!['PENDING', 'QUEUED', 'RUNNING'].includes(job.status)) {
      return res.status(400).json({ error: 'Job cannot be cancelled' });
    }

    // If running, try to cancel the Terraform process
    if (job.status === 'RUNNING') {
      const cancelled = cancelRunningJob(job.id);
      if (!cancelled) {
        return res.status(400).json({ error: 'Failed to cancel running job' });
      }
    }

    // Remove from queue if queued
    if (job.status === 'QUEUED') {
      const jobs = await provisioningQueue.getJobs(['waiting', 'delayed']);
      for (const queueJob of jobs) {
        if (queueJob.data.jobId === job.id) {
          await queueJob.remove();
          break;
        }
      }
    }

    const updated = await prisma.job.update({
      where: { id: req.params.id },
      data: {
        status: 'CANCELLED',
        completedAt: new Date(),
      },
    });

    // Emit status to SSE clients
    emitJobStatus(job.id, 'CANCELLED');

    // Send email notification for cancellation
    if (isEmailEnabled()) {
      await sendJobStatusEmail(job.id, 'CANCELLED');
    }

    // Audit log
    await auditRequest(req, {
      action: 'JOB_CANCELLED',
      resource: 'job',
      resourceId: job.id,
      details: { tenantId: job.tenantId, previousStatus: job.status },
    });

    res.json(updated);
  } catch (error) {
    console.error('Failed to cancel job:', error);
    res.status(500).json({ error: 'Failed to cancel job' });
  }
});
