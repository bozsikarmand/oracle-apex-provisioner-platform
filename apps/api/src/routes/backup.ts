import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import { strictRateLimit, exportRateLimit } from '../middleware/rateLimit.js';
import {
  createBackup,
  listBackups,
  getBackupInfo,
  restoreBackup,
  deleteBackup,
  exportData,
} from '../services/backup.js';
import { auditRequest } from '../services/audit.js';

export const backupRouter: Router = Router();

// List all backups
backupRouter.get('/', requireRole('ADMIN'), async (_req, res) => {
  try {
    const backups = listBackups();
    res.json(backups);
  } catch (error) {
    console.error('Failed to list backups:', error);
    res.status(500).json({ error: 'Failed to list backups' });
  }
});

// Create a new backup
backupRouter.post('/', requireRole('ADMIN'), strictRateLimit, async (req, res) => {
  try {
    const { includeAuditLogs = false } = req.body;
    const result = await createBackup(includeAuditLogs);

    await auditRequest(req, {
      action: 'TENANT_CREATED', // Using existing action type
      resource: 'backup',
      resourceId: result.filename,
      details: { stats: result.stats },
    });

    res.status(201).json(result);
  } catch (error) {
    console.error('Failed to create backup:', error);
    res.status(500).json({ error: 'Failed to create backup' });
  }
});

// Get backup info
backupRouter.get('/:filename', requireRole('ADMIN'), async (req, res) => {
  try {
    const info = getBackupInfo(req.params.filename as string);
    if (!info) {
      return res.status(404).json({ error: 'Backup not found' });
    }
    res.json(info);
  } catch (error) {
    console.error('Failed to get backup info:', error);
    res.status(500).json({ error: 'Failed to get backup info' });
  }
});

// Restore from backup
backupRouter.post('/:filename/restore', requireRole('ADMIN'), strictRateLimit, async (req, res) => {
  try {
    const filename = req.params.filename as string;
    const { restoreTenants, restoreUsers, restoreJobs, restoreResources } = req.body;

    const result = await restoreBackup(filename, {
      restoreTenants,
      restoreUsers,
      restoreJobs,
      restoreResources,
    });

    await auditRequest(req, {
      action: 'TENANT_UPDATED', // Using existing action type
      resource: 'backup',
      resourceId: filename,
      details: { restored: result.restored },
    });

    res.json(result);
  } catch (error) {
    console.error('Failed to restore backup:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to restore backup',
    });
  }
});

// Delete a backup
backupRouter.delete('/:filename', requireRole('ADMIN'), async (req, res) => {
  try {
    const filename = req.params.filename as string;
    const deleted = deleteBackup(filename);
    if (!deleted) {
      return res.status(404).json({ error: 'Backup not found' });
    }

    await auditRequest(req, {
      action: 'TENANT_DELETED', // Using existing action type
      resource: 'backup',
      resourceId: filename,
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Failed to delete backup:', error);
    res.status(500).json({ error: 'Failed to delete backup' });
  }
});

// Export data as JSON
backupRouter.get('/export/:type', requireRole('ADMIN'), exportRateLimit, async (req, res) => {
  try {
    const type = req.params.type as 'tenants' | 'jobs' | 'users' | 'resources' | 'audit';
    const { data, count } = await exportData(type);

    // Set download headers
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${type}-export-${Date.now()}.json"`);

    res.json({ type, count, exportedAt: new Date().toISOString(), data });
  } catch (error) {
    console.error('Failed to export data:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to export data',
    });
  }
});

// Export data as CSV
backupRouter.get('/export/:type/csv', requireRole('ADMIN'), exportRateLimit, async (req, res) => {
  try {
    const type = req.params.type as 'tenants' | 'jobs' | 'users' | 'resources' | 'audit';
    const { data } = await exportData(type);

    if (data.length === 0) {
      return res.status(404).json({ error: 'No data to export' });
    }

    // Convert to CSV
    const csv = jsonToCsv(data as Record<string, unknown>[]);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${type}-export-${Date.now()}.csv"`);
    res.send(csv);
  } catch (error) {
    console.error('Failed to export CSV:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to export CSV',
    });
  }
});

/**
 * Convert JSON array to CSV
 */
function jsonToCsv(data: Record<string, unknown>[]): string {
  if (data.length === 0) return '';

  // Get all unique keys
  const keys = new Set<string>();
  for (const item of data) {
    for (const key of Object.keys(item)) {
      // Skip nested objects
      if (typeof item[key] !== 'object' || item[key] === null) {
        keys.add(key);
      }
    }
  }

  const headers = Array.from(keys);

  // Create header row
  const headerRow = headers.map(escapeCSV).join(',');

  // Create data rows
  const rows = data.map((item) => {
    return headers
      .map((key) => {
        const value = item[key];
        if (value === null || value === undefined) return '';
        if (typeof value === 'object') return escapeCSV(JSON.stringify(value));
        return escapeCSV(String(value));
      })
      .join(',');
  });

  return [headerRow, ...rows].join('\n');
}

function escapeCSV(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
