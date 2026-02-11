import { Router, Request, Response } from 'express';
import { prisma } from '../index.js';
import { requireRole } from '../middleware/auth.js';
import { auditRequest } from '../services/audit.js';
import { getSharedDatabaseService } from '../services/shared-database.js';
import { sendWorkspaceRequestEmail } from '../services/email.js';
import { provisioningQueue } from '../queue/index.js';
import {
  CreateWorkspaceRequestSchema,
  ReviewWorkspaceRequestSchema,
} from '@apex-provisioner/shared';

export const workspaceRequestRouter: Router = Router();

/**
 * POST / — Submit a workspace request (any authenticated user)
 */
workspaceRequestRouter.post('/', async (req: Request, res: Response) => {
  try {
    const data = CreateWorkspaceRequestSchema.parse(req.body);
    const userId = req.user!.userId;

    // Check for existing pending request with same name from this user
    const existing = await prisma.workspaceRequest.findFirst({
      where: {
        requesterId: userId,
        workspaceName: data.workspaceName,
        status: { in: ['PENDING', 'APPROVED', 'PROVISIONING'] },
      },
    });

    if (existing) {
      return res.status(409).json({ error: 'You already have a pending request for this workspace name' });
    }

    const wsRequest = await prisma.workspaceRequest.create({
      data: {
        requesterId: userId,
        workspaceName: data.workspaceName,
        plan: data.plan,
        sharedDatabaseId: data.sharedDatabaseId,
        requestedSubdomain: data.requestedSubdomain,
      },
    });

    await auditRequest(req, {
      action: 'WORKSPACE_REQUESTED',
      resource: 'workspace_request',
      resourceId: wsRequest.id,
      details: { workspaceName: data.workspaceName, plan: data.plan },
    });

    res.status(201).json(wsRequest);
  } catch (error) {
    if (error instanceof Error && error.name === 'ZodError') {
      return res.status(400).json({ error: 'Validation failed', details: error });
    }
    console.error('Failed to create workspace request:', error);
    res.status(500).json({ error: 'Failed to create workspace request' });
  }
});

/**
 * GET / — List workspace requests (admin: all, user: own)
 */
workspaceRequestRouter.get('/', async (req: Request, res: Response) => {
  try {
    const isAdmin = req.user!.role === 'ADMIN';
    const status = req.query.status as string | undefined;

    const where: Record<string, unknown> = {};
    if (!isAdmin) {
      where.requesterId = req.user!.userId;
    }
    if (status) {
      where.status = status;
    }

    const requests = await prisma.workspaceRequest.findMany({
      where,
      include: {
        requester: { select: { id: true, name: true, email: true } },
        workspace: { select: { id: true, name: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(requests);
  } catch (error) {
    console.error('Failed to list workspace requests:', error);
    res.status(500).json({ error: 'Failed to list workspace requests' });
  }
});

/**
 * GET /:id — Get single request details
 */
workspaceRequestRouter.get('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const wsRequest = await prisma.workspaceRequest.findUnique({
      where: { id },
      include: {
        requester: { select: { id: true, name: true, email: true } },
        workspace: true,
      },
    });

    if (!wsRequest) {
      return res.status(404).json({ error: 'Request not found' });
    }

    // Non-admins can only see their own
    if (req.user!.role !== 'ADMIN' && wsRequest.requesterId !== req.user!.userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(wsRequest);
  } catch (error) {
    console.error('Failed to get workspace request:', error);
    res.status(500).json({ error: 'Failed to get workspace request' });
  }
});

/**
 * POST /:id/review — Admin approve or reject a request
 */
workspaceRequestRouter.post(
  '/:id/review',
  requireRole('ADMIN'),
  async (req: Request, res: Response) => {
    try {
      const id = req.params.id as string;
      const data = ReviewWorkspaceRequestSchema.parse(req.body);

      const wsRequest = await prisma.workspaceRequest.findUnique({
        where: { id },
        include: { requester: true },
      });

      if (!wsRequest) {
        return res.status(404).json({ error: 'Request not found' });
      }

      if (wsRequest.status !== 'PENDING') {
        return res.status(409).json({ error: `Request is already ${wsRequest.status}` });
      }

      if (data.action === 'REJECT') {
        // Reject the request
        const updated = await prisma.workspaceRequest.update({
          where: { id },
          data: {
            status: 'REJECTED',
            reviewedById: req.user!.userId,
            reviewedAt: new Date(),
            reviewNote: data.reviewNote,
          },
        });

        await auditRequest(req, {
          action: 'WORKSPACE_REJECTED',
          resource: 'workspace_request',
          resourceId: wsRequest.id,
          details: { workspaceName: wsRequest.workspaceName, note: data.reviewNote },
        });

        // Send rejection email
        sendWorkspaceRequestEmail(id, 'REJECTED', data.reviewNote).catch(() => {});

        return res.json(updated);
      }

      // APPROVE flow
      const dbService = getSharedDatabaseService();

      // Select database
      const dbId = await dbService.selectDatabase(data.sharedDatabaseId || wsRequest.sharedDatabaseId || undefined);
      if (!dbId) {
        return res.status(409).json({ error: 'No shared database with available capacity' });
      }

      // Check name availability
      const nameAvailable = await dbService.isWorkspaceNameAvailable(dbId, wsRequest.workspaceName);
      if (!nameAvailable) {
        return res.status(409).json({ error: `Workspace name "${wsRequest.workspaceName}" is already taken on the target database` });
      }

      // Create workspace record
      const schemaName = wsRequest.workspaceName.toUpperCase();
      const workspace = await prisma.workspace.create({
        data: {
          sharedDatabaseId: dbId,
          ownerId: wsRequest.requesterId,
          name: wsRequest.workspaceName.toUpperCase(),
          schemaName,
          plan: wsRequest.plan,
          customSubdomain: wsRequest.requestedSubdomain,
          adminEmail: wsRequest.requester.email,
          status: 'CREATING',
        },
      });

      // Create provisioning job
      const jobType = wsRequest.plan === 'FULL' ? 'WORKSPACE_PROVISION_FULL' : 'WORKSPACE_PROVISION_LITE';
      const job = await prisma.job.create({
        data: {
          type: jobType,
          status: 'PENDING',
          workspaceId: workspace.id,
          input: {
            workspaceId: workspace.id,
            plan: wsRequest.plan,
          },
        },
      });

      // Update workspace with job ID
      await prisma.workspace.update({
        where: { id: workspace.id },
        data: { provisionJobId: job.id },
      });

      // Update request status
      const updated = await prisma.workspaceRequest.update({
        where: { id },
        data: {
          status: 'APPROVED',
          sharedDatabaseId: dbId,
          reviewedById: req.user!.userId,
          reviewedAt: new Date(),
          reviewNote: data.reviewNote,
          workspaceId: workspace.id,
        },
      });

      // Enqueue the job
      await provisioningQueue.add(jobType, {
        jobId: job.id,
        tenantId: '',
        type: jobType,
        input: { workspaceId: workspace.id, plan: wsRequest.plan },
      });

      // Update job status to QUEUED
      await prisma.job.update({
        where: { id: job.id },
        data: { status: 'QUEUED' },
      });

      await auditRequest(req, {
        action: 'WORKSPACE_APPROVED',
        resource: 'workspace_request',
        resourceId: wsRequest.id,
        details: {
          workspaceName: wsRequest.workspaceName,
          dbId,
          workspaceId: workspace.id,
          jobId: job.id,
        },
      });

      // Send approval email
      sendWorkspaceRequestEmail(id, 'APPROVED', data.reviewNote).catch(() => {});

      res.json({ request: updated, workspace, job: { id: job.id } });
    } catch (error) {
      if (error instanceof Error && error.name === 'ZodError') {
        return res.status(400).json({ error: 'Validation failed', details: error });
      }
      console.error('Failed to review workspace request:', error);
      res.status(500).json({ error: 'Failed to review workspace request' });
    }
  }
);

/**
 * DELETE /:id — Cancel own pending request
 */
workspaceRequestRouter.delete('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    const wsRequest = await prisma.workspaceRequest.findUnique({
      where: { id },
    });

    if (!wsRequest) {
      return res.status(404).json({ error: 'Request not found' });
    }

    // Only requester or admin can cancel
    if (req.user!.role !== 'ADMIN' && wsRequest.requesterId !== req.user!.userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    if (wsRequest.status !== 'PENDING') {
      return res.status(409).json({ error: `Cannot cancel request in ${wsRequest.status} status` });
    }

    await prisma.workspaceRequest.delete({
      where: { id },
    });

    res.json({ message: 'Request cancelled' });
  } catch (error) {
    console.error('Failed to cancel workspace request:', error);
    res.status(500).json({ error: 'Failed to cancel workspace request' });
  }
});
