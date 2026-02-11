# Shared APEX Provisioning SQL

These SQL files document the Oracle SQL statements executed by the `WorkspaceProvisioner` service
(`apps/api/src/services/workspace-provisioner.ts`) when provisioning and destroying workspaces on
shared Oracle databases.

The actual SQL is embedded in the WorkspaceProvisioner TypeScript code and executed via the `oracledb`
thin client (no Oracle client installation required). These files serve as reference documentation.

## Directory Structure

### `lite/` — LITE plan provisioning
1. `01_create_schema.sql` — Create Oracle user with grants
2. `02_create_apex_workspace.sql` — Create APEX workspace via `APEX_INSTANCE_ADMIN.ADD_WORKSPACE`
3. `03_create_apex_user.sql` — Create APEX developer user via `APEX_UTIL.CREATE_USER`

### `destroy/` — Workspace destruction
1. `01_drop_workspace.sql` — Remove APEX workspace via `APEX_INSTANCE_ADMIN.REMOVE_WORKSPACE`
2. `02_drop_schema.sql` — Drop Oracle schema user(s) with CASCADE

## FULL Plan

FULL plan provisioning includes everything in LITE plus:
- LIB and LIB_LOG companion schemas
- Migration scripts from `dedicated/terraform/modules/provisioner-db/scripts/sql/migration/`
- PL/SQL packages from `dedicated/terraform/modules/provisioner-db/scripts/sql/pkgs/`

These are adapted from the dedicated provisioning scripts and executed via oracledb.
