import { Router, Request, Response } from 'express';
import { prisma } from '../index.js';

export const eventsRouter: Router = Router();

// Store active SSE connections
const clients = new Map<string, Set<Response>>();

/**
 * SSE endpoint for job log streaming
 */
eventsRouter.get('/jobs/:jobId/logs', async (req: Request, res: Response) => {
  const jobId = req.params.jobId as string;

  // Verify job exists and user has access
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    include: { tenant: true },
  });

  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  // Check access (admin, tenant member, or workspace owner)
  if (req.user?.role !== 'ADMIN') {
    if (job.tenantId && req.user?.tenantId !== job.tenantId) {
      return res.status(403).json({ error: 'Access denied' });
    }
    if (!job.tenantId && req.user?.role !== 'WORKSPACE_OWNER') {
      return res.status(403).json({ error: 'Access denied' });
    }
  }

  // Setup SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering

  // Send initial connection event
  res.write(`event: connected\ndata: ${JSON.stringify({ jobId })}\n\n`);

  // Send existing logs
  const existingLogs = await prisma.jobLog.findMany({
    where: { jobId },
    orderBy: { createdAt: 'asc' },
  });

  for (const log of existingLogs) {
    res.write(`event: log\ndata: ${JSON.stringify(log)}\n\n`);
  }

  // Send current job status
  res.write(`event: status\ndata: ${JSON.stringify({ status: job.status })}\n\n`);

  // Register client for updates
  if (!clients.has(jobId)) {
    clients.set(jobId, new Set());
  }
  clients.get(jobId)!.add(res);

  // Heartbeat to keep connection alive
  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 30000);

  // Cleanup on close
  req.on('close', () => {
    clearInterval(heartbeat);
    clients.get(jobId)?.delete(res);
    if (clients.get(jobId)?.size === 0) {
      clients.delete(jobId);
    }
  });
});

/**
 * Send log event to all connected clients for a job
 */
export function emitJobLog(jobId: string, log: {
  id: string;
  level: string;
  message: string;
  createdAt: Date;
}) {
  const jobClients = clients.get(jobId);
  if (!jobClients) return;

  const data = JSON.stringify(log);
  for (const client of jobClients) {
    client.write(`event: log\ndata: ${data}\n\n`);
  }
}

/**
 * Send status update to all connected clients for a job
 */
export function emitJobStatus(jobId: string, status: string, error?: string) {
  const jobClients = clients.get(jobId);
  if (!jobClients) return;

  const data = JSON.stringify({ status, error });
  for (const client of jobClients) {
    client.write(`event: status\ndata: ${data}\n\n`);
  }

  // Close connections if job is finished
  if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(status)) {
    for (const client of jobClients) {
      client.write(`event: complete\ndata: ${data}\n\n`);
      client.end();
    }
    clients.delete(jobId);
  }
}

/**
 * Get number of connected clients for a job
 */
export function getClientCount(jobId: string): number {
  return clients.get(jobId)?.size || 0;
}
