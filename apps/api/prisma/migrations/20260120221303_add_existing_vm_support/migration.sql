-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED', 'DELETED');

-- CreateEnum
CREATE TYPE "JobType" AS ENUM ('PROVISION_FULL', 'PROVISION_DB', 'PROVISION_WEB', 'PROVISION_PROXY', 'DESTROY', 'UPDATE_SECRETS', 'BACKUP', 'RESTORE', 'APEX_DEPLOY_FULL', 'APEX_DEPLOY_DB', 'APEX_DEPLOY_WEB', 'APEX_CONFIGURE', 'APEX_DESTROY');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'TENANT_ADMIN', 'TENANT_USER');

-- CreateEnum
CREATE TYPE "LogLevel" AS ENUM ('DEBUG', 'INFO', 'WARN', 'ERROR');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('LOGIN', 'LOGOUT', 'LOGIN_FAILED', 'PASSWORD_CHANGED', 'TENANT_CREATED', 'TENANT_UPDATED', 'TENANT_DELETED', 'JOB_CREATED', 'JOB_CANCELLED', 'USER_CREATED', 'USER_UPDATED', 'USER_DELETED', 'SETUP_STARTED', 'SETUP_COMPLETED', 'SETUP_STEP_COMPLETED', 'CONFIG_UPDATED');

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('VM_PROXY', 'VM_WEB', 'VM_DB');

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('PENDING', 'CREATING', 'RUNNING', 'STOPPED', 'ERROR', 'DESTROYING', 'DESTROYED');

-- CreateEnum
CREATE TYPE "ApexArchitecture" AS ENUM ('SINGLE_VM', 'MULTI_VM');

-- CreateEnum
CREATE TYPE "OrdsServerType" AS ENUM ('STANDALONE', 'TOMCAT');

-- CreateEnum
CREATE TYPE "OracleVersion" AS ENUM ('ORACLE_19C', 'ORACLE_21C', 'ORACLE_23AI', 'ORACLE_26AI');

-- CreateEnum
CREATE TYPE "ComponentSource" AS ENUM ('NEW', 'EXISTING', 'EXISTING_VM');

-- CreateEnum
CREATE TYPE "DeploymentStatus" AS ENUM ('PENDING', 'CONFIGURING', 'DEPLOYING', 'RUNNING', 'ERROR', 'DESTROYED');

-- CreateTable
CREATE TABLE "tenants" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "secretProvider" TEXT NOT NULL DEFAULT 'bitwarden',
    "secretProjectId" TEXT,
    "proxmoxNode" TEXT NOT NULL DEFAULT 'pve',
    "networkPrefix" TEXT NOT NULL DEFAULT '192.168.100',
    "vmIdOffset" INTEGER NOT NULL DEFAULT 100,
    "status" "TenantStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" "JobType" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "input" JSONB,
    "output" JSONB,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'TENANT_USER',
    "tenantId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "resetToken" TEXT,
    "resetTokenExpiry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_logs" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "level" "LogLevel" NOT NULL DEFAULT 'INFO',
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "userEmail" TEXT,
    "action" "AuditAction" NOT NULL,
    "resource" TEXT NOT NULL,
    "resourceId" TEXT,
    "details" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "success" BOOLEAN NOT NULL DEFAULT true,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resources" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" "ResourceType" NOT NULL,
    "name" TEXT NOT NULL,
    "vmId" INTEGER,
    "ipAddress" TEXT,
    "proxmoxNode" TEXT,
    "proxmoxVmName" TEXT,
    "status" "ResourceStatus" NOT NULL DEFAULT 'PENDING',
    "metadata" JSONB,
    "jobId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apex_deployments" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "architecture" "ApexArchitecture" NOT NULL DEFAULT 'MULTI_VM',
    "ordsServerType" "OrdsServerType" NOT NULL DEFAULT 'TOMCAT',
    "oracleVersion" "OracleVersion" NOT NULL DEFAULT 'ORACLE_26AI',
    "oracleEdition" TEXT NOT NULL DEFAULT 'free',
    "apexVersion" TEXT NOT NULL DEFAULT '24.2',
    "ordsVersion" TEXT NOT NULL DEFAULT '25.1',
    "tomcatVersion" TEXT NOT NULL DEFAULT '9.0.113',
    "dbSource" "ComponentSource" NOT NULL DEFAULT 'NEW',
    "webSource" "ComponentSource" NOT NULL DEFAULT 'NEW',
    "proxySource" "ComponentSource" NOT NULL DEFAULT 'NEW',
    "privateNetworkBridge" TEXT NOT NULL DEFAULT 'vmbr1',
    "privateNetworkSubnet" TEXT NOT NULL DEFAULT '192.168.100.0/24',
    "vmNamePrefix" TEXT NOT NULL DEFAULT 'apex-prod',
    "domain" TEXT,
    "useCloudflare" BOOLEAN NOT NULL DEFAULT true,
    "enableLandingPage" BOOLEAN NOT NULL DEFAULT false,
    "warpAccessEnabled" BOOLEAN NOT NULL DEFAULT false,
    "workspaceName" TEXT,
    "adminEmail" TEXT,
    "enableLibSchema" BOOLEAN NOT NULL DEFAULT false,
    "enablePortfolioApi" BOOLEAN NOT NULL DEFAULT false,
    "status" "DeploymentStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "apex_deployments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apex_db_configs" (
    "id" TEXT NOT NULL,
    "deploymentId" TEXT NOT NULL,
    "vmCores" INTEGER NOT NULL DEFAULT 4,
    "vmMemoryMb" INTEGER NOT NULL DEFAULT 16384,
    "vmDiskGb" INTEGER NOT NULL DEFAULT 50,
    "vmDataDiskGb" INTEGER NOT NULL DEFAULT 100,
    "ipAddress" TEXT,
    "hostname" TEXT,
    "port" INTEGER DEFAULT 1521,
    "serviceName" TEXT,
    "existingVmId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "apex_db_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apex_web_configs" (
    "id" TEXT NOT NULL,
    "deploymentId" TEXT NOT NULL,
    "vmCores" INTEGER NOT NULL DEFAULT 2,
    "vmMemoryMb" INTEGER NOT NULL DEFAULT 4096,
    "vmDiskGb" INTEGER NOT NULL DEFAULT 30,
    "ipAddress" TEXT,
    "ordsEndpoint" TEXT,
    "existingVmId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "apex_web_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apex_proxy_configs" (
    "id" TEXT NOT NULL,
    "deploymentId" TEXT NOT NULL,
    "vmCores" INTEGER NOT NULL DEFAULT 1,
    "vmMemoryMb" INTEGER NOT NULL DEFAULT 1024,
    "vmDiskGb" INTEGER NOT NULL DEFAULT 20,
    "ipAddress" TEXT,
    "useSharedProxy" BOOLEAN NOT NULL DEFAULT false,
    "sharedProxyIp" TEXT,
    "existingVmId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "apex_proxy_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_config" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "encrypted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_config_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenants_email_key" ON "tenants"("email");

-- CreateIndex
CREATE INDEX "jobs_tenantId_idx" ON "jobs"("tenantId");

-- CreateIndex
CREATE INDEX "jobs_status_idx" ON "jobs"("status");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_tenantId_idx" ON "users"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_refreshToken_key" ON "sessions"("refreshToken");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE INDEX "job_logs_jobId_idx" ON "job_logs"("jobId");

-- CreateIndex
CREATE INDEX "audit_logs_userId_idx" ON "audit_logs"("userId");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_resource_resourceId_idx" ON "audit_logs"("resource", "resourceId");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "resources_tenantId_idx" ON "resources"("tenantId");

-- CreateIndex
CREATE INDEX "resources_status_idx" ON "resources"("status");

-- CreateIndex
CREATE UNIQUE INDEX "resources_tenantId_type_key" ON "resources"("tenantId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "apex_deployments_tenantId_key" ON "apex_deployments"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "apex_db_configs_deploymentId_key" ON "apex_db_configs"("deploymentId");

-- CreateIndex
CREATE UNIQUE INDEX "apex_web_configs_deploymentId_key" ON "apex_web_configs"("deploymentId");

-- CreateIndex
CREATE UNIQUE INDEX "apex_proxy_configs_deploymentId_key" ON "apex_proxy_configs"("deploymentId");

-- CreateIndex
CREATE UNIQUE INDEX "system_config_key_key" ON "system_config"("key");

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_logs" ADD CONSTRAINT "job_logs_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resources" ADD CONSTRAINT "resources_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apex_deployments" ADD CONSTRAINT "apex_deployments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apex_db_configs" ADD CONSTRAINT "apex_db_configs_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "apex_deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apex_web_configs" ADD CONSTRAINT "apex_web_configs_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "apex_deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apex_proxy_configs" ADD CONSTRAINT "apex_proxy_configs_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "apex_deployments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
