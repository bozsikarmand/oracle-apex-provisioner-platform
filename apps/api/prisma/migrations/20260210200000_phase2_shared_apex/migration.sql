-- Phase 2: Shared APEX Hosting
-- New models: SharedDatabase, Workspace, WorkspaceRequest
-- Modified: Job (tenantId nullable, +workspaceId), User (+oidcSubject, password nullable)
-- New enums: WorkspacePlan, WorkspaceRequestStatus, WorkspaceStatus, SharedDatabaseStatus
-- Extended enums: UserRole, JobType, AuditAction

-- ============================================
-- New enums
-- ============================================

CREATE TYPE "WorkspacePlan" AS ENUM ('LITE', 'FULL');
CREATE TYPE "WorkspaceRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'PROVISIONING', 'REJECTED', 'COMPLETED', 'FAILED');
CREATE TYPE "WorkspaceStatus" AS ENUM ('CREATING', 'ACTIVE', 'SUSPENDED', 'DESTROYING', 'DESTROYED', 'ERROR');
CREATE TYPE "SharedDatabaseStatus" AS ENUM ('PENDING', 'VALIDATING', 'ACTIVE', 'FULL', 'MAINTENANCE', 'ERROR');

-- ============================================
-- Extend existing enums
-- ============================================

-- UserRole: add WORKSPACE_OWNER
ALTER TYPE "UserRole" ADD VALUE 'WORKSPACE_OWNER';

-- JobType: add workspace provisioning types
ALTER TYPE "JobType" ADD VALUE 'WORKSPACE_PROVISION_LITE';
ALTER TYPE "JobType" ADD VALUE 'WORKSPACE_PROVISION_FULL';
ALTER TYPE "JobType" ADD VALUE 'WORKSPACE_DESTROY';

-- AuditAction: add shared DB and workspace actions
ALTER TYPE "AuditAction" ADD VALUE 'SHARED_DB_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'SHARED_DB_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'SHARED_DB_DELETED';
ALTER TYPE "AuditAction" ADD VALUE 'SHARED_DB_VALIDATED';
ALTER TYPE "AuditAction" ADD VALUE 'WORKSPACE_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'WORKSPACE_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE 'WORKSPACE_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE 'WORKSPACE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'WORKSPACE_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'WORKSPACE_SUSPENDED';
ALTER TYPE "AuditAction" ADD VALUE 'WORKSPACE_DESTROYED';
ALTER TYPE "AuditAction" ADD VALUE 'WORKSPACE_UPDATED';

-- ============================================
-- Modify existing tables
-- ============================================

-- Job: make tenantId nullable (workspace jobs have no tenant)
ALTER TABLE "jobs" ALTER COLUMN "tenantId" DROP NOT NULL;

-- Job: drop existing FK constraint, re-add as nullable
ALTER TABLE "jobs" DROP CONSTRAINT "jobs_tenantId_fkey";
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Job: add workspaceId column
ALTER TABLE "jobs" ADD COLUMN "workspaceId" TEXT;

-- User: make password nullable (OIDC-only users)
ALTER TABLE "users" ALTER COLUMN "password" DROP NOT NULL;

-- User: add oidcSubject column
ALTER TABLE "users" ADD COLUMN "oidcSubject" TEXT;
CREATE UNIQUE INDEX "users_oidcSubject_key" ON "users"("oidcSubject");
CREATE INDEX "users_oidcSubject_idx" ON "users"("oidcSubject");

-- ============================================
-- New tables
-- ============================================

-- SharedDatabase
CREATE TABLE "shared_databases" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "hostname" TEXT NOT NULL,
    "port" INTEGER NOT NULL DEFAULT 1521,
    "serviceName" TEXT NOT NULL DEFAULT 'FREEPDB1',
    "secretProvider" TEXT NOT NULL DEFAULT 'openbao',
    "secretPath" TEXT,
    "ordsBaseUrl" TEXT,
    "maxWorkspaces" INTEGER NOT NULL DEFAULT 50,
    "tenantId" TEXT,
    "resourceId" TEXT,
    "oracleVersion" TEXT,
    "apexVersion" TEXT,
    "status" "SharedDatabaseStatus" NOT NULL DEFAULT 'PENDING',
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shared_databases_pkey" PRIMARY KEY ("id")
);

-- Workspace
CREATE TABLE "workspaces" (
    "id" TEXT NOT NULL,
    "sharedDatabaseId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "schemaName" TEXT NOT NULL,
    "plan" "WorkspacePlan" NOT NULL DEFAULT 'LITE',
    "customSubdomain" TEXT,
    "status" "WorkspaceStatus" NOT NULL DEFAULT 'CREATING',
    "adminEmail" TEXT NOT NULL,
    "provisionJobId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

-- WorkspaceRequest
CREATE TABLE "workspace_requests" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "workspaceName" TEXT NOT NULL,
    "plan" "WorkspacePlan" NOT NULL DEFAULT 'LITE',
    "sharedDatabaseId" TEXT,
    "requestedSubdomain" TEXT,
    "status" "WorkspaceRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "workspaceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_requests_pkey" PRIMARY KEY ("id")
);

-- ============================================
-- Indexes
-- ============================================

-- Workspace indexes
CREATE UNIQUE INDEX "workspaces_customSubdomain_key" ON "workspaces"("customSubdomain");
CREATE UNIQUE INDEX "workspaces_sharedDatabaseId_name_key" ON "workspaces"("sharedDatabaseId", "name");
CREATE UNIQUE INDEX "workspaces_sharedDatabaseId_schemaName_key" ON "workspaces"("sharedDatabaseId", "schemaName");
CREATE INDEX "workspaces_ownerId_idx" ON "workspaces"("ownerId");
CREATE INDEX "workspaces_sharedDatabaseId_idx" ON "workspaces"("sharedDatabaseId");

-- WorkspaceRequest indexes
CREATE UNIQUE INDEX "workspace_requests_workspaceId_key" ON "workspace_requests"("workspaceId");
CREATE INDEX "workspace_requests_requesterId_idx" ON "workspace_requests"("requesterId");
CREATE INDEX "workspace_requests_status_idx" ON "workspace_requests"("status");

-- ============================================
-- Foreign keys
-- ============================================

-- Workspace FKs
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_sharedDatabaseId_fkey" FOREIGN KEY ("sharedDatabaseId") REFERENCES "shared_databases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- WorkspaceRequest FKs
ALTER TABLE "workspace_requests" ADD CONSTRAINT "workspace_requests_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "workspace_requests" ADD CONSTRAINT "workspace_requests_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;
