import { Router } from 'express';
import { prisma } from '../index.js';
import { isEmailEnabled } from '../services/email.js';
import { provisioningQueue } from '../queue/index.js';
import { requireRole } from '../middleware/auth.js';
import { getRequestMetrics, getRequestLogs } from '../middleware/requestLogger.js';

export const healthRouter: Router = Router();

// Basic health check (public)
healthRouter.get('/', async (_req, res) => {
  try {
    // Check database connection
    await prisma.$queryRaw`SELECT 1`;

    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      services: {
        database: 'connected',
        email: isEmailEnabled() ? 'configured' : 'disabled',
      },
    });
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      services: {
        database: 'disconnected',
        email: isEmailEnabled() ? 'configured' : 'disabled',
      },
    });
  }
});

// Detailed metrics (admin only)
healthRouter.get('/metrics', requireRole('ADMIN'), async (_req, res) => {
  try {
    const startTime = process.hrtime();

    // Database metrics
    const dbStart = process.hrtime();
    await prisma.$queryRaw`SELECT 1`;
    const dbLatency = process.hrtime(dbStart);
    const dbLatencyMs = dbLatency[0] * 1000 + dbLatency[1] / 1000000;

    // Get counts in parallel
    const [
      tenantStats,
      jobStats,
      userStats,
      resourceStats,
      recentJobStats,
      queueStats,
    ] = await Promise.all([
      // Tenant statistics
      prisma.tenant.groupBy({
        by: ['status'],
        _count: true,
      }),
      // Job statistics
      prisma.job.groupBy({
        by: ['status'],
        _count: true,
      }),
      // User statistics
      prisma.user.aggregate({
        _count: true,
        where: { isActive: true },
      }),
      // Resource statistics
      prisma.resource.groupBy({
        by: ['status'],
        _count: true,
      }),
      // Recent job performance (last 24 hours)
      prisma.job.findMany({
        where: {
          status: 'COMPLETED',
          completedAt: {
            gte: new Date(Date.now() - 24 * 60 * 60 * 1000),
          },
        },
        select: {
          startedAt: true,
          completedAt: true,
          type: true,
        },
      }),
      // Queue statistics
      getQueueStats(),
    ]);

    // Calculate job durations
    const jobDurations = recentJobStats
      .filter((j) => j.startedAt && j.completedAt)
      .map((j) => ({
        type: j.type,
        duration: new Date(j.completedAt!).getTime() - new Date(j.startedAt!).getTime(),
      }));

    const avgJobDuration =
      jobDurations.length > 0
        ? jobDurations.reduce((acc, j) => acc + j.duration, 0) / jobDurations.length
        : 0;

    // Group by job type
    const durationByType: Record<string, { count: number; avgDuration: number }> = {};
    for (const jd of jobDurations) {
      if (!durationByType[jd.type]) {
        durationByType[jd.type] = { count: 0, avgDuration: 0 };
      }
      durationByType[jd.type].count++;
      durationByType[jd.type].avgDuration += jd.duration;
    }
    for (const type of Object.keys(durationByType)) {
      durationByType[type].avgDuration /= durationByType[type].count;
    }

    // Transform stats to objects
    const tenantsByStatus: Record<string, number> = {};
    for (const t of tenantStats) {
      tenantsByStatus[t.status] = t._count;
    }

    const jobsByStatus: Record<string, number> = {};
    for (const j of jobStats) {
      jobsByStatus[j.status] = j._count;
    }

    const resourcesByStatus: Record<string, number> = {};
    for (const r of resourceStats) {
      resourcesByStatus[r.status] = r._count;
    }

    const totalTime = process.hrtime(startTime);
    const totalMs = totalTime[0] * 1000 + totalTime[1] / 1000000;

    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: {
        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
      },
      services: {
        database: {
          status: 'connected',
          latencyMs: Math.round(dbLatencyMs * 100) / 100,
        },
        email: {
          status: isEmailEnabled() ? 'configured' : 'disabled',
        },
        queue: queueStats,
      },
      stats: {
        tenants: {
          total: Object.values(tenantsByStatus).reduce((a, b) => a + b, 0),
          byStatus: tenantsByStatus,
        },
        jobs: {
          total: Object.values(jobsByStatus).reduce((a, b) => a + b, 0),
          byStatus: jobsByStatus,
          last24h: {
            completed: recentJobStats.length,
            avgDurationMs: Math.round(avgJobDuration),
            byType: durationByType,
          },
        },
        users: {
          active: userStats._count,
        },
        resources: {
          total: Object.values(resourcesByStatus).reduce((a, b) => a + b, 0),
          byStatus: resourcesByStatus,
        },
      },
      responseTimeMs: Math.round(totalMs * 100) / 100,
    });
  } catch (error) {
    console.error('Failed to get metrics:', error);
    res.status(500).json({ error: 'Failed to get metrics' });
  }
});

// Request metrics (admin only)
healthRouter.get('/requests', requireRole('ADMIN'), (_req, res) => {
  const metrics = getRequestMetrics();
  res.json(metrics);
});

// Recent request logs (admin only)
healthRouter.get('/requests/logs', requireRole('ADMIN'), (req, res) => {
  const limit = parseInt(req.query.limit as string) || 100;
  const logs = getRequestLogs(limit);
  res.json(logs);
});

async function getQueueStats() {
  try {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      provisioningQueue.getWaitingCount(),
      provisioningQueue.getActiveCount(),
      provisioningQueue.getCompletedCount(),
      provisioningQueue.getFailedCount(),
      provisioningQueue.getDelayedCount(),
    ]);

    return {
      status: 'connected',
      waiting,
      active,
      completed,
      failed,
      delayed,
    };
  } catch (error) {
    return {
      status: 'disconnected',
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}
