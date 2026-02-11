import { prisma } from '../index.js';
import { getSecretProvider } from './secrets/index.js';
import { generatePassword } from './secrets/generator.js';
import { getConnection, SYSDBA, Connection } from 'oracledb';

export interface ValidationResult {
  success: boolean;
  oracleVersion?: string;
  apexVersion?: string;
  error?: string;
}

export interface CapacityInfo {
  current: number;
  max: number;
  available: number;
}

/**
 * Service for managing shared Oracle databases
 */
export class SharedDatabaseService {
  /**
   * Validate Oracle connection and detect versions
   */
  async validateConnection(dbId: string): Promise<ValidationResult> {
    const db = await prisma.sharedDatabase.findUnique({
      where: { id: dbId },
    });

    if (!db) {
      return { success: false, error: 'Database not found' };
    }

    let connection: Connection | undefined;

    try {
      const sysPassword = await this.getSysPassword(dbId, db.secretProvider, db.secretPath);

      connection = await getConnection({
        user: 'SYS',
        password: sysPassword,
        privilege: SYSDBA,
        connectString: `${db.hostname}:${db.port}/${db.serviceName}`,
      });

      // Get Oracle version
      const versionResult = await connection.execute<{ BANNER: string }>(
        `SELECT BANNER FROM V$VERSION WHERE ROWNUM = 1`
      );
      const oracleVersion = versionResult.rows?.[0]?.BANNER || 'Unknown';

      // Get APEX version
      let apexVersion = 'Unknown';
      try {
        const apexResult = await connection.execute<{ VERSION_NO: string }>(
          `SELECT VERSION_NO FROM APEX_RELEASE`
        );
        apexVersion = apexResult.rows?.[0]?.VERSION_NO || 'Unknown';
      } catch {
        // APEX may not be installed
        apexVersion = 'Not installed';
      }

      // Update DB record
      await prisma.sharedDatabase.update({
        where: { id: dbId },
        data: {
          status: 'ACTIVE',
          oracleVersion,
          apexVersion,
          lastCheckedAt: new Date(),
          lastError: null,
        },
      });

      return { success: true, oracleVersion, apexVersion };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Connection failed';

      await prisma.sharedDatabase.update({
        where: { id: dbId },
        data: {
          status: 'ERROR',
          lastCheckedAt: new Date(),
          lastError: errorMsg,
        },
      });

      return { success: false, error: errorMsg };
    } finally {
      if (connection) {
        try { await connection.close(); } catch { /* ignore */ }
      }
    }
  }

  /**
   * Select the best database for a new workspace (most available capacity)
   */
  async selectDatabase(preferredDbId?: string): Promise<string | null> {
    if (preferredDbId) {
      const db = await prisma.sharedDatabase.findUnique({
        where: { id: preferredDbId },
        include: { _count: { select: { workspaces: true } } },
      });
      if (db && db.status === 'ACTIVE' && db._count.workspaces < db.maxWorkspaces) {
        return db.id;
      }
    }

    // Find active DB with most available capacity
    const databases = await prisma.sharedDatabase.findMany({
      where: { status: 'ACTIVE' },
      include: { _count: { select: { workspaces: true } } },
      orderBy: { createdAt: 'asc' },
    });

    let bestDb: typeof databases[0] | null = null;
    let bestCapacity = 0;

    for (const db of databases) {
      const available = db.maxWorkspaces - db._count.workspaces;
      if (available > bestCapacity) {
        bestCapacity = available;
        bestDb = db;
      }
    }

    return bestDb?.id || null;
  }

  /**
   * Check if a workspace name is available on a given database
   */
  async isWorkspaceNameAvailable(dbId: string, name: string): Promise<boolean> {
    const existing = await prisma.workspace.findFirst({
      where: {
        sharedDatabaseId: dbId,
        OR: [
          { name: name.toUpperCase() },
          { schemaName: name.toUpperCase() },
        ],
      },
    });
    return !existing;
  }

  /**
   * Get capacity info for a shared database
   */
  async getCapacity(dbId: string): Promise<CapacityInfo> {
    const db = await prisma.sharedDatabase.findUnique({
      where: { id: dbId },
      include: {
        _count: {
          select: {
            workspaces: {
              where: { status: { not: 'DESTROYED' } },
            },
          },
        },
      },
    });

    if (!db) {
      return { current: 0, max: 0, available: 0 };
    }

    const current = db._count.workspaces;
    return {
      current,
      max: db.maxWorkspaces,
      available: db.maxWorkspaces - current,
    };
  }

  /**
   * Store SYS password for a shared database in the secret provider
   */
  async storeCredentials(dbId: string, sysPassword: string, secretProvider: string): Promise<string> {
    const provider = getSecretProvider(secretProvider);
    const secretPath = `shared-db/${dbId}`;

    // Create project/path in secret provider
    const project = await provider.createProject(dbId, `shared-db-${dbId}`);

    // Store SYS password
    await provider.setSecret(project.id, 'sys-password', sysPassword);

    // Update DB record with secret path
    await prisma.sharedDatabase.update({
      where: { id: dbId },
      data: { secretPath: project.id },
    });

    return project.id;
  }

  /**
   * Get SYS password from secret provider
   */
  async getSysPassword(dbId: string, secretProvider: string, secretPath: string | null): Promise<string> {
    if (!secretPath) {
      throw new Error('No secret path configured for this database');
    }

    const provider = getSecretProvider(secretProvider);
    const password = await provider.getSecret(secretPath, 'sys-password');

    if (!password) {
      throw new Error('SYS password not found in secret provider');
    }

    return password;
  }

  /**
   * Store workspace credentials in secret provider
   */
  async storeWorkspaceCredentials(
    dbId: string,
    workspaceName: string,
    secretProvider: string,
    secretPath: string | null,
    credentials: Record<string, string>
  ): Promise<void> {
    if (!secretPath) {
      throw new Error('No secret path configured for this database');
    }

    const provider = getSecretProvider(secretProvider);

    for (const [key, value] of Object.entries(credentials)) {
      await provider.setSecret(secretPath, `workspace-${workspaceName}-${key}`, value);
    }
  }
}

// Singleton
let sharedDatabaseService: SharedDatabaseService | null = null;

export function getSharedDatabaseService(): SharedDatabaseService {
  if (!sharedDatabaseService) {
    sharedDatabaseService = new SharedDatabaseService();
  }
  return sharedDatabaseService;
}
