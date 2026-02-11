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

      // Step 4 (FULL only): Create LIB schemas, tables, triggers, grants, synonyms
      if (plan === 'FULL') {
        await this.createLibSchemas(connection, schemaName, schemaPassword, onLog);

        if (this.cancelled) throw new Error('Job cancelled');

        await this.grantLibPrivileges(connection, schemaName, onLog);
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
    password: string,
    onLog: WorkspaceProvisionConfig['onLog']
  ): Promise<void> {
    const lib = `${baseSchemaName}_LIB`;
    const libLog = `${baseSchemaName}_LIB_LOG`;
    // Short prefix for constraint names (Oracle 30-char limit)
    const pfx = baseSchemaName.substring(0, 10);

    // ── 1. Create LIB schema ──
    await onLog('INFO', `Creating LIB schema ${lib}...`);
    await conn.execute(`
      CREATE USER ${lib} IDENTIFIED BY "${password}"
        DEFAULT TABLESPACE USERS TEMPORARY TABLESPACE TEMP
        QUOTA UNLIMITED ON USERS
    `);
    for (const priv of ['CREATE SESSION', 'CREATE TABLE', 'CREATE VIEW', 'CREATE SEQUENCE',
                         'CREATE PROCEDURE', 'CREATE TRIGGER', 'CREATE TYPE', 'CREATE SYNONYM']) {
      await conn.execute(`GRANT ${priv} TO ${lib}`);
    }

    // ── 2. Create LIB_LOG schema ──
    await onLog('INFO', `Creating LIB_LOG schema ${libLog}...`);
    await conn.execute(`
      CREATE USER ${libLog} IDENTIFIED BY "${password}"
        DEFAULT TABLESPACE USERS TEMPORARY TABLESPACE TEMP
        QUOTA UNLIMITED ON USERS
    `);
    for (const priv of ['CREATE SESSION', 'CREATE TABLE', 'CREATE SEQUENCE', 'CREATE TRIGGER']) {
      await conn.execute(`GRANT ${priv} TO ${libLog}`);
    }

    await conn.commit();

    // ── 3. Create LIB tables ──
    await onLog('INFO', 'Creating LIB core tables...');

    // lib_users (core identity table)
    await conn.execute(`
      CREATE TABLE ${lib}.lib_users (
        id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        email_address VARCHAR2(320) NOT NULL UNIQUE,
        password VARCHAR2(4000) NOT NULL,
        first_name VARCHAR2(4000),
        middle_name VARCHAR2(4000),
        last_name VARCHAR2(4000),
        is_user_active NUMBER(1) DEFAULT 1 CHECK (is_user_active IN (0, 1)),
        is_mfa_active NUMBER(1) DEFAULT 0 CHECK (is_mfa_active IN (0, 1))
      )
    `);

    // lib_applications
    await conn.execute(`
      CREATE TABLE ${lib}.lib_applications (
        id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        code VARCHAR2(100) NOT NULL UNIQUE,
        name VARCHAR2(500) NOT NULL,
        description VARCHAR2(4000),
        is_active NUMBER(1) DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_date TIMESTAMP DEFAULT SYSTIMESTAMP,
        updated_date TIMESTAMP DEFAULT SYSTIMESTAMP
      )
    `);

    // lib_themes
    await conn.execute(`
      CREATE TABLE ${lib}.lib_themes (
        id NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id NUMBER NOT NULL,
        app_id NUMBER NOT NULL,
        theme_id NUMBER NOT NULL,
        style VARCHAR2(100),
        created_at TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        updated_at TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        CONSTRAINT fk_${pfx}_themes_uid FOREIGN KEY (user_id)
          REFERENCES ${lib}.lib_users(id) ON DELETE CASCADE,
        CONSTRAINT uk_${pfx}_themes_ua UNIQUE (user_id, app_id)
      )
    `);

    // lib_authenticator (TOTP)
    await conn.execute(`
      CREATE TABLE ${lib}.lib_authenticator (
        id NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        secret VARCHAR2(100) NOT NULL,
        user_id NUMBER NOT NULL,
        created_at TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        updated_at TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        is_active NUMBER(1) DEFAULT 1 NOT NULL,
        CONSTRAINT fk_${pfx}_auth_uid FOREIGN KEY (user_id)
          REFERENCES ${lib}.lib_users(id) ON DELETE CASCADE,
        CONSTRAINT uk_${pfx}_auth_user UNIQUE (user_id)
      )
    `);

    // lib_mfa_auth_types_user
    await conn.execute(`
      CREATE TABLE ${lib}.lib_mfa_auth_types_user (
        id NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        setup_item_id NUMBER,
        auth_order NUMBER NOT NULL,
        user_id NUMBER NOT NULL,
        auth_type VARCHAR2(50) NOT NULL,
        is_enabled NUMBER(1) DEFAULT 1 NOT NULL,
        created_at TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        updated_at TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        CONSTRAINT fk_${pfx}_mfa_uid FOREIGN KEY (user_id)
          REFERENCES ${lib}.lib_users(id) ON DELETE CASCADE,
        CONSTRAINT uk_${pfx}_mfa_ut UNIQUE (user_id, auth_type),
        CONSTRAINT ck_${pfx}_mfa_type CHECK (auth_type IN ('TOTP', 'EMAIL', 'SMS', 'RECOVERY'))
      )
    `);

    // lib_token
    await conn.execute(`
      CREATE TABLE ${lib}.lib_token (
        id NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        token VARCHAR2(500) NOT NULL,
        action VARCHAR2(100) NOT NULL,
        is_active NUMBER(1) DEFAULT 1 NOT NULL,
        number_of_tries NUMBER DEFAULT 0 NOT NULL,
        max_tries NUMBER DEFAULT 3 NOT NULL,
        expires_on TIMESTAMP NOT NULL,
        user_id NUMBER NOT NULL,
        created_at TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        used_at TIMESTAMP,
        CONSTRAINT fk_${pfx}_token_uid FOREIGN KEY (user_id)
          REFERENCES ${lib}.lib_users(id) ON DELETE CASCADE,
        CONSTRAINT ck_${pfx}_token_act CHECK (action IN ('EMAIL_MFA', 'SMS_MFA', 'PASSWORD_RESET', 'EMAIL_VERIFY'))
      )
    `);

    // lib_recovery_codes
    await conn.execute(`
      CREATE TABLE ${lib}.lib_recovery_codes (
        id NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        code VARCHAR2(100) NOT NULL,
        is_active NUMBER(1) DEFAULT 1 NOT NULL,
        number_of_tries NUMBER DEFAULT 0 NOT NULL,
        max_tries NUMBER DEFAULT 1 NOT NULL,
        creation_date TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        use_date TIMESTAMP,
        user_id NUMBER NOT NULL,
        CONSTRAINT fk_${pfx}_rc_uid FOREIGN KEY (user_id)
          REFERENCES ${lib}.lib_users(id) ON DELETE CASCADE
      )
    `);

    // lib_session
    await conn.execute(`
      CREATE TABLE ${lib}.lib_session (
        id NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        ip_address VARCHAR2(45),
        user_agent VARCHAR2(4000),
        browser_name VARCHAR2(100),
        browser_version VARCHAR2(50),
        engine_name VARCHAR2(100),
        os_name VARCHAR2(100),
        os_version VARCHAR2(50),
        os_version_name VARCHAR2(100),
        platform_type VARCHAR2(50),
        start_time TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        end_time TIMESTAMP,
        last_activity_time TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        country VARCHAR2(100),
        city VARCHAR2(200),
        latitude NUMBER,
        longitude NUMBER,
        accuracy NUMBER,
        is_active NUMBER(1) DEFAULT 1 NOT NULL
      )
    `);

    await onLog('INFO', 'Creating LIB security tables...');

    // lib_login_attempts
    await conn.execute(`
      CREATE TABLE ${lib}.lib_login_attempts (
        id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        user_id NUMBER,
        email_address VARCHAR2(320) NOT NULL,
        attempt_timestamp TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        ip_address VARCHAR2(45),
        user_agent VARCHAR2(4000),
        attempt_result VARCHAR2(20) NOT NULL CHECK (attempt_result IN ('SUCCESS', 'FAILED', 'LOCKED')),
        failure_reason VARCHAR2(200),
        CONSTRAINT fk_${pfx}_la_uid FOREIGN KEY (user_id)
          REFERENCES ${lib}.lib_users(id) ON DELETE SET NULL
      )
    `);
    await conn.execute(`CREATE INDEX idx_${pfx}_la_email ON ${lib}.lib_login_attempts(email_address, attempt_timestamp DESC)`);
    await conn.execute(`CREATE INDEX idx_${pfx}_la_user ON ${lib}.lib_login_attempts(user_id, attempt_timestamp DESC)`);

    // lib_password_history
    await conn.execute(`
      CREATE TABLE ${lib}.lib_password_history (
        history_id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        user_id NUMBER NOT NULL,
        password_hash VARCHAR2(4000) NOT NULL,
        created_at TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
        CONSTRAINT fk_${pfx}_ph_uid FOREIGN KEY (user_id)
          REFERENCES ${lib}.lib_users(id) ON DELETE CASCADE
      )
    `);
    await conn.execute(`CREATE INDEX idx_${pfx}_ph_user ON ${lib}.lib_password_history(user_id, created_at DESC)`);

    // lib_config
    await conn.execute(`
      CREATE TABLE ${lib}.lib_config (
        config_key VARCHAR2(100) NOT NULL PRIMARY KEY,
        config_value VARCHAR2(4000) NOT NULL,
        description VARCHAR2(500),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT SYSTIMESTAMP NOT NULL
      )
    `);

    // Generate MFA encryption key
    await conn.execute(`
      BEGIN
        INSERT INTO ${lib}.lib_config (config_key, config_value, description)
        VALUES ('MFA_ENCRYPTION_KEY', RAWTOHEX(DBMS_CRYPTO.RANDOMBYTES(32)),
                'Auto-generated per workspace. DO NOT change after MFA is in use.');
      EXCEPTION WHEN DUP_VAL_ON_INDEX THEN NULL;
      END;
    `);

    await conn.commit();

    // ── 4. Create LIB_LOG tables ──
    await onLog('INFO', 'Creating LIB_LOG audit tables...');

    await conn.execute(`
      CREATE TABLE ${libLog}.lib_users_log (
        log_id NUMBER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        operation_type VARCHAR2(10) NOT NULL CHECK (operation_type IN ('INSERT', 'UPDATE', 'DELETE')),
        operation_timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
        operation_user VARCHAR2(128) DEFAULT USER NOT NULL,
        id NUMBER,
        email_address VARCHAR2(320),
        first_name VARCHAR2(4000),
        middle_name VARCHAR2(4000),
        last_name VARCHAR2(4000),
        is_user_active NUMBER(1),
        is_mfa_active NUMBER(1),
        old_values CLOB,
        new_values CLOB
      )
    `);
    await conn.execute(`CREATE INDEX idx_${pfx}_ul_ts ON ${libLog}.lib_users_log(operation_timestamp)`);
    await conn.execute(`CREATE INDEX idx_${pfx}_ul_op ON ${libLog}.lib_users_log(operation_type)`);
    await conn.execute(`CREATE INDEX idx_${pfx}_ul_uid ON ${libLog}.lib_users_log(id)`);

    await conn.commit();

    // ── 5. Create audit trigger ──
    await onLog('INFO', 'Creating audit trigger on lib_users...');

    await conn.execute(`
      CREATE OR REPLACE TRIGGER ${lib}.trg_lib_users_audit
        AFTER INSERT OR UPDATE OR DELETE ON ${lib}.lib_users
        FOR EACH ROW
      DECLARE
        v_op VARCHAR2(10);
        v_old CLOB;
        v_new CLOB;
      BEGIN
        IF INSERTING THEN v_op := 'INSERT';
        ELSIF UPDATING THEN v_op := 'UPDATE';
        ELSIF DELETING THEN v_op := 'DELETE';
        END IF;

        IF UPDATING OR DELETING THEN
          v_old := JSON_OBJECT(
            'id' VALUE :OLD.id, 'email_address' VALUE :OLD.email_address,
            'first_name' VALUE :OLD.first_name, 'last_name' VALUE :OLD.last_name
          );
        END IF;

        IF INSERTING OR UPDATING THEN
          v_new := JSON_OBJECT(
            'id' VALUE :NEW.id, 'email_address' VALUE :NEW.email_address,
            'first_name' VALUE :NEW.first_name, 'last_name' VALUE :NEW.last_name
          );
        END IF;

        INSERT INTO ${libLog}.lib_users_log (
          operation_type, id, email_address, first_name, middle_name, last_name,
          is_user_active, is_mfa_active, old_values, new_values
        ) VALUES (
          v_op, COALESCE(:NEW.id, :OLD.id), COALESCE(:NEW.email_address, :OLD.email_address),
          COALESCE(:NEW.first_name, :OLD.first_name), COALESCE(:NEW.middle_name, :OLD.middle_name),
          COALESCE(:NEW.last_name, :OLD.last_name),
          COALESCE(:NEW.is_user_active, :OLD.is_user_active),
          COALESCE(:NEW.is_mfa_active, :OLD.is_mfa_active),
          v_old, v_new
        );
      EXCEPTION WHEN OTHERS THEN NULL;
      END;
    `);

    await conn.commit();
  }

  private async grantLibPrivileges(
    conn: Connection,
    baseSchemaName: string,
    onLog: WorkspaceProvisionConfig['onLog']
  ): Promise<void> {
    const lib = `${baseSchemaName}_LIB`;
    const libLog = `${baseSchemaName}_LIB_LOG`;

    await onLog('INFO', 'Granting cross-schema privileges...');

    // ── LIB table grants → workspace schema ──
    const libTables = [
      'lib_users', 'lib_applications', 'lib_themes', 'lib_authenticator',
      'lib_mfa_auth_types_user', 'lib_token', 'lib_recovery_codes',
      'lib_session', 'lib_login_attempts', 'lib_password_history',
    ];
    for (const table of libTables) {
      await conn.execute(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${lib}.${table} TO ${baseSchemaName}`);
    }

    // lib_config: read-only for workspace
    await conn.execute(`GRANT SELECT ON ${lib}.lib_config TO ${baseSchemaName}`);

    // ── LIB_LOG grants ──
    await conn.execute(`GRANT INSERT ON ${libLog}.lib_users_log TO ${lib}`);
    await conn.execute(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${libLog}.lib_users_log TO ${baseSchemaName}`);

    await conn.commit();

    // ── Create synonyms in workspace schema ──
    await onLog('INFO', 'Creating synonyms in workspace schema...');

    for (const table of [...libTables, 'lib_config']) {
      await conn.execute(`CREATE OR REPLACE SYNONYM ${baseSchemaName}.${table} FOR ${lib}.${table}`);
    }
    await conn.execute(`CREATE OR REPLACE SYNONYM ${baseSchemaName}.lib_users_log FOR ${libLog}.lib_users_log`);

    await conn.commit();
    await onLog('INFO', 'FULL plan LIB setup complete');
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
