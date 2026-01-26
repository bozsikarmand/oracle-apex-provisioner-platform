import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { queryAuditLogs } from '../services/audit.js';
import { AuditAction } from '@prisma/client';

export const auditRouter: Router = Router();

// Get audit logs (admin only)
auditRouter.get('/', requireRole('ADMIN'), async (req, res) => {
  try {
    const {
      userId,
      action,
      resource,
      resourceId,
      startDate,
      endDate,
      limit,
      offset,
    } = req.query;

    const result = await queryAuditLogs({
      userId: userId as string | undefined,
      action: action as AuditAction | undefined,
      resource: resource as string | undefined,
      resourceId: resourceId as string | undefined,
      startDate: startDate ? new Date(startDate as string) : undefined,
      endDate: endDate ? new Date(endDate as string) : undefined,
      limit: limit ? parseInt(limit as string, 10) : 50,
      offset: offset ? parseInt(offset as string, 10) : 0,
    });

    res.json(result);
  } catch (error) {
    console.error('Failed to query audit logs:', error);
    res.status(500).json({ error: 'Failed to query audit logs' });
  }
});

// Get audit actions enum for filtering
auditRouter.get('/actions', requireRole('ADMIN'), (_req, res) => {
  const actions = Object.values(AuditAction);
  res.json(actions);
});
