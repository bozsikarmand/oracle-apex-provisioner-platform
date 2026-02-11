import { getConnection, SYSDBA, Connection } from 'oracledb';
import { prisma } from '../index.js';
import { getSharedDatabaseService } from './shared-database.js';
import { generatePassword } from './secrets/generator.js';

export interface WorkspaceProvisionConfig {
  jobId: string;
  workspaceId: string;
  plan: 'LITE' | 'FULL';
  onLog: (level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR', message: string) => Promise<void>;
}

export interface WorkspaceProvisionResult {
  success: boolean;
  schemaName: string;
  schemaPassword: string;
  adminPassword: string;
  error?: string;
}

/**
 * Provisions APEX workspaces on shared Oracle databases using SQL.
 * Uses oracledb thin mode (no Oracle client required).
 */
export class WorkspaceProvisioner {
  private cancelled = false;

  cancel(): void {
    this.cancelled = true;
  }

  /**
   * Provision a workspace (LITE or FULL plan)
   */
  async provision(config: WorkspaceProvisionConfig): Promise<WorkspaceProvisionResult> {
    const { jobId, workspaceId, plan, onLog } = config;
    this.cancelled = false;

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { sharedDatabase: true, owner: true },
    });

    if (!workspace) {
      throw new Error('Workspace not found');
    }

    const db = workspace.sharedDatabase;
    const dbService = getSharedDatabaseService();

    await onLog('INFO', `Starting ${plan} provisioning for workspace "${workspace.name}" on ${db.name}`);

    // Get SYS password
    const sysPassword = await dbService.getSysPassword(db.id, db.secretProvider, db.secretPath);

    // Generate credentials
    const schemaPassword = generatePassword(24);
    const adminPassword = generatePassword(20);
    const schemaName = workspace.schemaName;

    let connection: Connection | undefined;

    try {
      connection = await getConnection({
        user: 'SYS',
        password: sysPassword,
        privilege: SYSDBA,
        connectString: `${db.hostname}:${db.port}/${db.serviceName}`,
      });

      if (this.cancelled) throw new Error('Job cancelled');

      // Step 1: Create schema user
      await onLog('INFO', `Creating schema user ${schemaName}...`);
      await this.createSchemaUser(connection, schemaName, schemaPassword);

      if (this.cancelled) throw new Error('Job cancelled');

      // Step 2: Create APEX workspace
      await onLog('INFO', `Creating APEX workspace ${workspace.name}...`);
      await this.createApexWorkspace(connection, workspace.name, schemaName);

      if (this.cancelled) throw new Error('Job cancelled');

      // Step 3: Create APEX developer user
      await onLog('INFO', 'Creating APEX developer user...');
      await this.createApexUser(
        connection,
        workspace.name,
        workspace.owner.email,
        workspace.owner.name,
        adminPassword
      );

      if (this.cancelled) throw new Error('Job cancelled');

      // Step 4 (FULL only): Create LIB schemas + PL/SQL packages
      if (plan === 'FULL') {
        await onLog('INFO', 'Creating LIB and LIB_LOG schemas...');
        await this.createLibSchemas(connection, schemaName, schemaPassword);

        await onLog('INFO', 'Granting cross-schema privileges...');
        await this.grantLibPrivileges(connection, schemaName);
      }

      // Store credentials in secret provider
      await onLog('INFO', 'Storing credentials in secret provider...');
      await dbService.storeWorkspaceCredentials(
        db.id,
        workspace.name,
        db.secretProvider,
        db.secretPath,
        {
          'schema-password': schemaPassword,
          'admin-password': adminPassword,
        }
      );

      // Update workspace status
      await prisma.workspace.update({
        where: { id: workspaceId },
        data: { status: 'ACTIVE' },
      });

      await onLog('INFO', `Workspace "${workspace.name}" provisioned successfully`);

      return {
        success: true,
        schemaName,
        schemaPassword,
        adminPassword,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';

      await prisma.workspace.update({
        where: { id: workspaceId },
        data: { status: 'ERROR' },
      });

      await onLog('ERROR', `Provisioning failed: ${errorMsg}`);

      return {
        success: false,
        schemaName,
        schemaPassword,
        adminPassword,
        error: errorMsg,
      };
    } finally {
      if (connection) {
        try { await connection.close(); } catch { /* ignore */ }
      }
    }
  }

  /**
   * Destroy a workspace (drop schema + remove APEX workspace)
   */
  async destroy(
    workspaceId: string,
    onLog: (level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR', message: string) => Promise<void>
  ): Promise<void> {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { sharedDatabase: true },
    });

    if (!workspace) {
      throw new Error('Workspace not found');
    }

    const db = workspace.sharedDatabase;
    const dbService = getSharedDatabaseService();
    const sysPassword = await dbService.getSysPassword(db.id, db.secretProvider, db.secretPath);

    let connection: Connection | undefined;

    try {
      connection = await getConnection({
        user: 'SYS',
        password: sysPassword,
        privilege: SYSDBA,
        connectString: `${db.hostname}:${db.port}/${db.serviceName}`,
      });

      // Remove APEX workspace first
      await onLog('INFO', `Removing APEX workspace ${workspace.name}...`);
      await connection.execute(`
        BEGIN
          APEX_INSTANCE_ADMIN.REMOVE_WORKSPACE(
            p_workspace => '${workspace.name}',
            p_drop_users => 'N',
            p_drop_tablespaces => 'N'
          );
        END;
      `);

      // Drop main schema
      await onLog('INFO', `Dropping schema ${workspace.schemaName}...`);
      await connection.execute(`DROP USER ${workspace.schemaName} CASCADE`);

      // Drop LIB schemas if FULL plan
      if (workspace.plan === 'FULL') {
        const libSchema = `${workspace.schemaName}_LIB`;
        const libLogSchema = `${workspace.schemaName}_LIB_LOG`;

        await onLog('INFO', `Dropping LIB schemas...`);
        try {
          await connection.execute(`DROP USER ${libSchema} CASCADE`);
        } catch { /* may not exist */ }
        try {
          await connection.execute(`DROP USER ${libLogSchema} CASCADE`);
        } catch { /* may not exist */ }
      }

      await connection.commit();

      // Update workspace status
      await prisma.workspace.update({
        where: { id: workspaceId },
        data: { status: 'DESTROYED' },
      });

      await onLog('INFO', `Workspace "${workspace.name}" destroyed successfully`);
    } finally {
      if (connection) {
        try { await connection.close(); } catch { /* ignore */ }
      }
    }
  }

  /**
   * Suspend a workspace (lock schema account)
   */
  async suspend(workspaceId: string): Promise<void> {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { sharedDatabase: true },
    });

    if (!workspace) throw new Error('Workspace not found');

    const db = workspace.sharedDatabase;
    const dbService = getSharedDatabaseService();
    const sysPassword = await dbService.getSysPassword(db.id, db.secretProvider, db.secretPath);

    let connection: Connection | undefined;
    try {
      connection = await getConnection({
        user: 'SYS',
        password: sysPassword,
        privilege: SYSDBA,
        connectString: `${db.hostname}:${db.port}/${db.serviceName}`,
      });

      await connection.execute(`ALTER USER ${workspace.schemaName} ACCOUNT LOCK`);

      await prisma.workspace.update({
        where: { id: workspaceId },
        data: { status: 'SUSPENDED' },
      });
    } finally {
      if (connection) {
        try { await connection.close(); } catch { /* ignore */ }
      }
    }
  }

  /**
   * Activate a suspended workspace (unlock schema account)
   */
  async activate(workspaceId: string): Promise<void> {
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { sharedDatabase: true },
    });

    if (!workspace) throw new Error('Workspace not found');

    const db = workspace.sharedDatabase;
    const dbService = getSharedDatabaseService();
    const sysPassword = await dbService.getSysPassword(db.id, db.secretProvider, db.secretPath);

    let connection: Connection | undefined;
    try {
      connection = await getConnection({
        user: 'SYS',
        password: sysPassword,
        privilege: SYSDBA,
        connectString: `${db.hostname}:${db.port}/${db.serviceName}`,
      });

      await connection.execute(`ALTER USER ${workspace.schemaName} ACCOUNT UNLOCK`);

      await prisma.workspace.update({
        where: { id: workspaceId },
        data: { status: 'ACTIVE' },
      });
    } finally {
      if (connection) {
        try { await connection.close(); } catch { /* ignore */ }
      }
    }
  }

  // ── Private SQL helpers ──────────────────────────────────

  private async createSchemaUser(
    conn: Connection,
    schemaName: string,
    password: string
  ): Promise<void> {
    // Create user with default tablespace
    await conn.execute(`
      CREATE USER ${schemaName} IDENTIFIED BY "${password}"
        DEFAULT TABLESPACE USERS
        TEMPORARY TABLESPACE TEMP
        QUOTA UNLIMITED ON USERS
    `);

    // Grant basic privileges
    await conn.execute(`GRANT CREATE SESSION TO ${schemaName}`);
    await conn.execute(`GRANT CREATE TABLE TO ${schemaName}`);
    await conn.execute(`GRANT CREATE VIEW TO ${schemaName}`);
    await conn.execute(`GRANT CREATE SEQUENCE TO ${schemaName}`);
    await conn.execute(`GRANT CREATE PROCEDURE TO ${schemaName}`);
    await conn.execute(`GRANT CREATE TRIGGER TO ${schemaName}`);
    await conn.execute(`GRANT CREATE TYPE TO ${schemaName}`);
    await conn.execute(`GRANT CREATE SYNONYM TO ${schemaName}`);

    await conn.commit();
  }

  private async createApexWorkspace(
    conn: Connection,
    workspaceName: string,
    schemaName: string
  ): Promise<void> {
    await conn.execute(`
      BEGIN
        APEX_INSTANCE_ADMIN.ADD_WORKSPACE(
          p_workspace_id   => NULL,
          p_workspace      => '${workspaceName}',
          p_primary_schema => '${schemaName}',
          p_additional_schemas => NULL
        );
      END;
    `);
    await conn.commit();
  }

  private async createApexUser(
    conn: Connection,
    workspaceName: string,
    email: string,
    displayName: string,
    password: string
  ): Promise<void> {
    await conn.execute(`
      BEGIN
        APEX_UTIL.SET_WORKSPACE('${workspaceName}');
        APEX_UTIL.CREATE_USER(
          p_user_name                    => '${email}',
          p_email_address                => '${email}',
          p_first_name                   => '${displayName}',
          p_web_password                 => '${password}',
          p_developer_privs              => 'ADMIN:CREATE:DATA_LOADER:EDIT:HELP:MONITOR:SQL',
          p_default_schema               => '${workspaceName}',
          p_change_password_on_first_use => 'Y'
        );
      END;
    `);
    await conn.commit();
  }

  private async createLibSchemas(
    conn: Connection,
    baseSchemaName: string,
    password: string
  ): Promise<void> {
    const libSchema = `${baseSchemaName}_LIB`;
    const libLogSchema = `${baseSchemaName}_LIB_LOG`;

    // Create LIB schema
    await conn.execute(`
      CREATE USER ${libSchema} IDENTIFIED BY "${password}"
        DEFAULT TABLESPACE USERS
        TEMPORARY TABLESPACE TEMP
        QUOTA UNLIMITED ON USERS
    `);
    await conn.execute(`GRANT CREATE SESSION TO ${libSchema}`);
    await conn.execute(`GRANT CREATE TABLE TO ${libSchema}`);
    await conn.execute(`GRANT CREATE VIEW TO ${libSchema}`);
    await conn.execute(`GRANT CREATE SEQUENCE TO ${libSchema}`);
    await conn.execute(`GRANT CREATE PROCEDURE TO ${libSchema}`);
    await conn.execute(`GRANT CREATE TRIGGER TO ${libSchema}`);
    await conn.execute(`GRANT CREATE TYPE TO ${libSchema}`);
    await conn.execute(`GRANT CREATE SYNONYM TO ${libSchema}`);

    // Create LIB_LOG schema
    await conn.execute(`
      CREATE USER ${libLogSchema} IDENTIFIED BY "${password}"
        DEFAULT TABLESPACE USERS
        TEMPORARY TABLESPACE TEMP
        QUOTA UNLIMITED ON USERS
    `);
    await conn.execute(`GRANT CREATE SESSION TO ${libLogSchema}`);
    await conn.execute(`GRANT CREATE TABLE TO ${libLogSchema}`);
    await conn.execute(`GRANT CREATE SEQUENCE TO ${libLogSchema}`);
    await conn.execute(`GRANT CREATE TRIGGER TO ${libLogSchema}`);

    await conn.commit();
  }

  private async grantLibPrivileges(
    conn: Connection,
    baseSchemaName: string
  ): Promise<void> {
    const libSchema = `${baseSchemaName}_LIB`;
    const libLogSchema = `${baseSchemaName}_LIB_LOG`;

    // Main schema can read/write LIB objects
    await conn.execute(`GRANT SELECT ANY TABLE TO ${baseSchemaName}`);
    await conn.execute(`GRANT EXECUTE ANY PROCEDURE TO ${baseSchemaName}`);

    // LIB can write to LIB_LOG
    await conn.execute(`GRANT INSERT ON ${libLogSchema}.AUDIT_LOG TO ${libSchema}`);

    // Main schema can execute LIB procedures
    await conn.execute(`GRANT CREATE SYNONYM TO ${baseSchemaName}`);

    await conn.commit();
  }
}

// Singleton
let workspaceProvisioner: WorkspaceProvisioner | null = null;

export function getWorkspaceProvisioner(): WorkspaceProvisioner {
  if (!workspaceProvisioner) {
    workspaceProvisioner = new WorkspaceProvisioner();
  }
  return workspaceProvisioner;
}
