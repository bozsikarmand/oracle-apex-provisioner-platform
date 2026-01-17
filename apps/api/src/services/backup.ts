import { prisma } from '../index.js';
import * as fs from 'fs';
import * as path from 'path';

interface BackupData {
  version: string;
  createdAt: string;
  tenants: unknown[];
  users: unknown[];
  jobs: unknown[];
  resources: unknown[];
  auditLogs?: unknown[];
}

const BACKUP_VERSION = '1.0';
const BACKUP_DIR = process.env.BACKUP_DIR || './backups';

/**
 * Create a backup of the database
 */
export async function createBackup(includeAuditLogs = false): Promise<{
  filename: string;
  size: number;
  stats: {
    tenants: number;
    users: number;
    jobs: number;
    resources: number;
    auditLogs?: number;
  };
}> {
  // Ensure backup directory exists
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  // Fetch all data
  const [tenants, users, jobs, resources, auditLogs] = await Promise.all([
    prisma.tenant.findMany({
      include: {
        secrets: true,
      },
    }),
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        tenantId: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        // Exclude password hash for security
      },
    }),
    prisma.job.findMany({
      include: {
        logs: true,
      },
    }),
    prisma.resource.findMany(),
    includeAuditLogs
      ? prisma.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 10000, // Limit audit logs
        })
      : [],
  ]);

  const backupData: BackupData = {
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    tenants,
    users,
    jobs,
    resources,
  };

  if (includeAuditLogs) {
    backupData.auditLogs = auditLogs;
  }

  // Generate filename with timestamp
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `backup-${timestamp}.json`;
  const filepath = path.join(BACKUP_DIR, filename);

  // Write backup file
  const content = JSON.stringify(backupData, null, 2);
  fs.writeFileSync(filepath, content, 'utf-8');

  const stats = fs.statSync(filepath);

  return {
    filename,
    size: stats.size,
    stats: {
      tenants: tenants.length,
      users: users.length,
      jobs: jobs.length,
      resources: resources.length,
      ...(includeAuditLogs && { auditLogs: auditLogs.length }),
    },
  };
}

/**
 * List available backups
 */
export function listBackups(): {
  filename: string;
  size: number;
  createdAt: string;
}[] {
  if (!fs.existsSync(BACKUP_DIR)) {
    return [];
  }

  const files = fs.readdirSync(BACKUP_DIR);
  return files
    .filter((f) => f.startsWith('backup-') && f.endsWith('.json'))
    .map((filename) => {
      const filepath = path.join(BACKUP_DIR, filename);
      const stats = fs.statSync(filepath);
      return {
        filename,
        size: stats.size,
        createdAt: stats.mtime.toISOString(),
      };
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

/**
 * Get backup info without loading full content
 */
export function getBackupInfo(filename: string): BackupData | null {
  const filepath = path.join(BACKUP_DIR, filename);

  if (!fs.existsSync(filepath)) {
    return null;
  }

  try {
    const content = fs.readFileSync(filepath, 'utf-8');
    const data = JSON.parse(content) as BackupData;
    return {
      version: data.version,
      createdAt: data.createdAt,
      tenants: [], // Don't return full data
      users: [],
      jobs: [],
      resources: [],
    };
  } catch {
    return null;
  }
}

/**
 * Restore from a backup file
 * WARNING: This will overwrite existing data!
 */
export async function restoreBackup(
  filename: string,
  options: {
    restoreTenants?: boolean;
    restoreUsers?: boolean;
    restoreJobs?: boolean;
    restoreResources?: boolean;
  } = {}
): Promise<{
  restored: {
    tenants: number;
    users: number;
    jobs: number;
    resources: number;
  };
}> {
  const {
    restoreTenants = true,
    restoreUsers = false,
    restoreJobs = false,
    restoreResources = true,
  } = options;

  const filepath = path.join(BACKUP_DIR, filename);

  if (!fs.existsSync(filepath)) {
    throw new Error('Backup file not found');
  }

  const content = fs.readFileSync(filepath, 'utf-8');
  const data = JSON.parse(content) as BackupData;

  if (data.version !== BACKUP_VERSION) {
    throw new Error(`Incompatible backup version: ${data.version}`);
  }

  const restored = {
    tenants: 0,
    users: 0,
    jobs: 0,
    resources: 0,
  };

  // Use transaction for atomicity
  await prisma.$transaction(async (tx) => {
    // Restore tenants
    if (restoreTenants && data.tenants.length > 0) {
      for (const tenant of data.tenants as any[]) {
        const { secrets, ...tenantData } = tenant;
        await tx.tenant.upsert({
          where: { id: tenantData.id },
          create: tenantData,
          update: tenantData,
        });

        // Restore secrets
        if (secrets && secrets.length > 0) {
          for (const secret of secrets) {
            await tx.tenantSecret.upsert({
              where: { id: secret.id },
              create: secret,
              update: secret,
            });
          }
        }

        restored.tenants++;
      }
    }

    // Restore resources
    if (restoreResources && data.resources.length > 0) {
      for (const resource of data.resources as any[]) {
        await tx.resource.upsert({
          where: { id: resource.id },
          create: resource,
          update: resource,
        });
        restored.resources++;
      }
    }

    // Restore users (careful - no passwords in backup)
    if (restoreUsers && data.users.length > 0) {
      for (const user of data.users as any[]) {
        // Only update existing users, don't create new ones
        const existingUser = await tx.user.findUnique({
          where: { id: user.id },
        });
        if (existingUser) {
          await tx.user.update({
            where: { id: user.id },
            data: {
              name: user.name,
              role: user.role,
              tenantId: user.tenantId,
              isActive: user.isActive,
            },
          });
          restored.users++;
        }
      }
    }

    // Restore jobs
    if (restoreJobs && data.jobs.length > 0) {
      for (const job of data.jobs as any[]) {
        const { logs, ...jobData } = job;
        await tx.job.upsert({
          where: { id: jobData.id },
          create: jobData,
          update: jobData,
        });

        if (logs && logs.length > 0) {
          for (const log of logs) {
            await tx.jobLog.upsert({
              where: { id: log.id },
              create: log,
              update: log,
            });
          }
        }

        restored.jobs++;
      }
    }
  });

  return { restored };
}

/**
 * Delete a backup file
 */
export function deleteBackup(filename: string): boolean {
  const filepath = path.join(BACKUP_DIR, filename);

  if (!fs.existsSync(filepath)) {
    return false;
  }

  fs.unlinkSync(filepath);
  return true;
}

/**
 * Export data as JSON for download
 */
export async function exportData(type: 'tenants' | 'jobs' | 'users' | 'resources' | 'audit'): Promise<{
  data: unknown[];
  count: number;
}> {
  let data: unknown[];

  switch (type) {
    case 'tenants':
      data = await prisma.tenant.findMany({
        include: {
          _count: {
            select: { jobs: true, resources: true },
          },
        },
      });
      break;
    case 'jobs':
      data = await prisma.job.findMany({
        include: {
          tenant: {
            select: { name: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      });
      break;
    case 'users':
      data = await prisma.user.findMany({
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          createdAt: true,
          tenant: {
            select: { name: true },
          },
        },
      });
      break;
    case 'resources':
      data = await prisma.resource.findMany({
        include: {
          tenant: {
            select: { name: true },
          },
        },
      });
      break;
    case 'audit':
      data = await prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 1000,
      });
      break;
    default:
      throw new Error(`Unknown export type: ${type}`);
  }

  return { data, count: data.length };
}
