import { Queue, Worker, Job, QueueOptions, WorkerOptions } from 'bullmq';
import IORedis from 'ioredis';
import { Prisma } from '@prisma/client';
import { prisma } from '../index.js';
import { TenantProvisioner, getProvisioner } from '../services/terraform/index.js';
import { ApexProvisioner, getApexProvisioner } from '../services/terraform/apex-provisioner.js';
import { emitJobLog, emitJobStatus } from '../routes/events.js';
import { sendJobStatusEmail, sendWorkspaceRequestEmail, isEmailEnabled } from '../services/email.js';
import { audit } from '../services/audit.js';

// Track running provisioners by job ID for cancellation
const runningProvisioners = new Map<string, TenantProvisioner>();
const runningApexProvisioners = new Map<string, ApexProvisioner>();

/**
 * Cancel a running job by stopping the Terraform process
 */
export function cancelRunningJob(jobId: string): boolean {
  // Try regular provisioner first
  const provisioner = runningProvisioners.get(jobId);
  if (provisioner) {
    provisioner.cancel();
    runningProvisioners.delete(jobId);
    return true;
  }

  // Try APEX provisioner
  const apexProvisioner = runningApexProvisioners.get(jobId);
  if (apexProvisioner) {
    apexProvisioner.cancel();
    runningApexProvisioners.delete(jobId);
    return true;
  }

  return false;
}

const connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});

// Queue for provisioning jobs
export const provisioningQueue = new Queue('provisioning', {
  connection: connection as QueueOptions['connection'],
  defaultJobOptions: {
    attempts: 1, // Terraform jobs shouldn't auto-retry
    removeOnComplete: 100,
    removeOnFail: 100,
  },
});

interface ProvisioningJobData {
  jobId: string;
  tenantId: string;
  type: string;
  input?: Record<string, unknown>;
}

// Worker to process provisioning jobs
export const provisioningWorker = new Worker<ProvisioningJobData>(
  'provisioning',
  async (job: Job<ProvisioningJobData>) => {
    const { jobId, tenantId, type } = job.data;

    console.log(`Processing job ${jobId} (${type}) for tenant ${tenantId}`);

    // Update job status to RUNNING
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: 'RUNNING',
        startedAt: new Date(),
      },
    });

    // Emit status update to SSE clients
    emitJobStatus(jobId, 'RUNNING');

    try {
      // Handle workspace jobs (no tenant required)
      if (['WORKSPACE_PROVISION_LITE', 'WORKSPACE_PROVISION_FULL', 'WORKSPACE_DESTROY'].includes(type)) {
        const result = await handleWorkspaceJob(type, jobId, job.data.input);

        await prisma.job.update({
          where: { id: jobId },
          data: {
            status: 'COMPLETED',
            completedAt: new Date(),
            output: result as Prisma.InputJsonValue,
          },
        });

        await addJobLog(jobId, 'INFO', 'Job completed successfully');
        emitJobStatus(jobId, 'COMPLETED');

        if (isEmailEnabled()) {
          await sendJobStatusEmail(jobId, 'COMPLETED');
        }

        return result;
      }

      // Get tenant configuration (required for tenant-based jobs)
      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
      });

      if (!tenant) {
        throw new Error('Tenant not found');
      }

      // Execute provisioning based on type
      let result: Record<string, unknown>;

      if (['PROVISION_FULL', 'PROVISION_DB', 'PROVISION_WEB', 'PROVISION_PROXY', 'DESTROY'].includes(type)) {
        // Use Terraform provisioner with SSE-enabled logging
        const provisioner = getProvisioner();

        // Track the provisioner for potential cancellation
        runningProvisioners.set(jobId, provisioner);

        let provisionResult;
        try {
          provisionResult = await provisioner.provision({
            tenantId,
            jobId,
            type: type as any,
            onLog: async (level, message) => {
              await addJobLog(jobId, level, message);
            },
          });
        } finally {
          // Clean up tracking
          runningProvisioners.delete(jobId);
        }

        if (!provisionResult.success) {
          throw new Error(provisionResult.error || 'Provisioning failed');
        }

        result = {
          type,
          tenantId: tenant.id,
          outputs: provisionResult.outputs,
          completedAt: new Date().toISOString(),
        };
      } else if (['APEX_DEPLOY_FULL', 'APEX_DEPLOY_DB', 'APEX_DEPLOY_WEB', 'APEX_CONFIGURE'].includes(type)) {
        // Use APEX-specific provisioner
        const apexProvisioner = getApexProvisioner();

        // Track the provisioner for potential cancellation
        runningApexProvisioners.set(jobId, apexProvisioner);

        // Map job type to deploy type
        const deployTypeMap: Record<string, 'FULL' | 'DB' | 'WEB' | 'CONFIGURE'> = {
          APEX_DEPLOY_FULL: 'FULL',
          APEX_DEPLOY_DB: 'DB',
          APEX_DEPLOY_WEB: 'WEB',
          APEX_CONFIGURE: 'CONFIGURE',
        };

        const deployType = deployTypeMap[type] || 'FULL';
        const deploymentId = (job.data.input as any)?.deploymentId;

        if (!deploymentId) {
          throw new Error('Deployment ID is required for APEX jobs');
        }

        let apexResult;
        try {
          apexResult = await apexProvisioner.provision({
            tenantId,
            jobId,
            deploymentId,
            deployType,
            onLog: async (level, message) => {
              await addJobLog(jobId, level, message);
            },
          });
        } finally {
          // Clean up tracking
          runningApexProvisioners.delete(jobId);
        }

        if (!apexResult.success) {
          throw new Error(apexResult.error || 'APEX provisioning failed');
        }

        result = {
          type,
          tenantId: tenant.id,
          deploymentId,
          deployType,
          outputs: apexResult.outputs,
          completedAt: new Date().toISOString(),
        };
      } else if (type === 'APEX_DESTROY') {
        // Handle APEX destroy
        await addJobLog(jobId, 'INFO', 'Starting APEX infrastructure destruction...');

        // Get deployment
        const deployment = await prisma.apexDeployment.findFirst({
          where: { tenantId },
        });

        if (deployment) {
          // Update deployment status
          await prisma.apexDeployment.update({
            where: { id: deployment.id },
            data: { status: 'DESTROYED' },
          });
        }

        // Mark resources as destroyed
        await prisma.resource.updateMany({
          where: { tenantId },
          data: { status: 'DESTROYED' },
        });

        await addJobLog(jobId, 'INFO', 'APEX infrastructure marked as destroyed');

        result = {
          type,
          tenantId: tenant.id,
          message: 'APEX infrastructure destroyed',
          completedAt: new Date().toISOString(),
        };
      } else {
        // Handle other job types
        result = await handleOtherJobTypes(type, tenant, jobId, job.data.input);
      }

      // Update job as completed
      await prisma.job.update({
        where: { id: jobId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          output: result as Prisma.InputJsonValue,
        },
      });

      await addJobLog(jobId, 'INFO', 'Job completed successfully');

      // Emit completion status to SSE clients
      emitJobStatus(jobId, 'COMPLETED');

      // Send email notification
      if (isEmailEnabled()) {
        await sendJobStatusEmail(jobId, 'COMPLETED');
      }

      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      await prisma.job.update({
        where: { id: jobId },
        data: {
          status: 'FAILED',
          completedAt: new Date(),
          error: errorMessage,
        },
      });

      await addJobLog(jobId, 'ERROR', `Job failed: ${errorMessage}`);

      // Emit failure status to SSE clients
      emitJobStatus(jobId, 'FAILED', errorMessage);

      // Send email notification for failure
      if (isEmailEnabled()) {
        await sendJobStatusEmail(jobId, 'FAILED', errorMessage);
      }

      throw error;
    }
  },
  {
    connection: connection as WorkerOptions['connection'],
    concurrency: 1, // Only 1 terraform job at a time to prevent conflicts
  }
);

// Helper to add job logs and emit SSE events
async function addJobLog(
  jobId: string,
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR',
  message: string,
  metadata?: Record<string, unknown>
) {
  const log = await prisma.jobLog.create({
    data: {
      jobId,
      level,
      message,
      metadata: (metadata as Prisma.InputJsonValue) || undefined,
    },
  });

  // Emit to connected SSE clients
  emitJobLog(jobId, {
    id: log.id,
    level: log.level,
    message: log.message,
    createdAt: log.createdAt,
  });
}

// Handle non-terraform job types
async function handleOtherJobTypes(
  type: string,
  tenant: { id: string; name: string; secretProvider: string },
  jobId: string,
  input?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  switch (type) {
    case 'UPDATE_SECRETS':
      await addJobLog(jobId, 'INFO', 'Updating secrets...');
      return await handleSecretRotation(tenant, jobId);

    case 'BACKUP':
      await addJobLog(jobId, 'INFO', 'Creating backup...');
      return await handleBackup(tenant, jobId, input);

    case 'RESTORE':
      await addJobLog(jobId, 'INFO', 'Restoring from backup...');
      return await handleRestore(tenant, jobId, input);

    default:
      throw new Error(`Unknown job type: ${type}`);
  }
}

/**
 * Handle secret rotation for a tenant
 */
async function handleSecretRotation(
  tenant: { id: string; name: string; secretProvider: string },
  jobId: string
): Promise<Record<string, unknown>> {
  const { getSecretProvider, InfisicalProvider } = await import('../services/secrets/index.js');
  const { generatePassword } = await import('../services/secrets/generator.js');

  const tenantData = await prisma.tenant.findUnique({
    where: { id: tenant.id },
  });

  if (!tenantData?.secretProjectId) {
    throw new Error('Tenant has no secret project configured');
  }

  const provider = getSecretProvider(tenant.secretProvider);
  const rotatedSecrets: string[] = [];

  await addJobLog(jobId, 'INFO', `Rotating secrets for tenant ${tenant.name}...`);

  // Get list of secrets to rotate
  const secretsToRotate = [
    'oracle-sys-password',
    'apex-admin-password',
    'apex-public-user-password',
    'ords-public-user-password',
  ];

  for (const secretKey of secretsToRotate) {
    try {
      const newPassword = generatePassword(24);
      await provider.setSecret(tenantData.secretProjectId, secretKey, newPassword);
      rotatedSecrets.push(secretKey);
      await addJobLog(jobId, 'INFO', `Rotated secret: ${secretKey}`);
    } catch (error) {
      await addJobLog(jobId, 'WARN', `Failed to rotate ${secretKey}: ${error}`);
    }
  }

  await addJobLog(jobId, 'INFO', `Secret rotation complete. Rotated ${rotatedSecrets.length} secrets.`);

  return {
    type: 'UPDATE_SECRETS',
    tenantId: tenant.id,
    rotatedSecrets,
    message: `Rotated ${rotatedSecrets.length} secrets`,
  };
}

/**
 * Handle backup creation for a tenant
 */
async function handleBackup(
  tenant: { id: string; name: string; secretProvider: string },
  jobId: string,
  input?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const { getProxmoxService } = await import('../services/proxmox.js');
  const { getSecretProvider, InfisicalProvider } = await import('../services/secrets/index.js');
  const fs = await import('fs/promises');
  const path = await import('path');
  const os = await import('os');

  const includeSecrets = input?.includeSecrets === true;
  const includeVMSnapshots = input?.includeVMSnapshots === true;

  const tenantData = await prisma.tenant.findUnique({
    where: { id: tenant.id },
  });

  if (!tenantData) {
    throw new Error('Tenant not found');
  }

  // Get deployment configuration
  const deployment = await prisma.apexDeployment.findUnique({
    where: { tenantId: tenant.id },
    include: {
      dbConfig: true,
      webConfig: true,
      proxyConfig: true,
    },
  });

  if (!deployment) {
    throw new Error('No APEX deployment found for this tenant');
  }

  // Get resources
  const resources = await prisma.resource.findMany({
    where: { tenantId: tenant.id },
  });

  await addJobLog(jobId, 'INFO', `Found ${resources.length} resources to backup`);

  // Prepare backup data
  const backupData: Record<string, unknown> = {
    version: '1.0',
    createdAt: new Date().toISOString(),
    tenant: {
      id: tenantData.id,
      name: tenantData.name,
      email: tenantData.email,
      proxmoxNode: tenantData.proxmoxNode,
      networkPrefix: tenantData.networkPrefix,
      secretProvider: tenantData.secretProvider,
    },
    deployment,
    resources,
  };

  // Include secrets if requested
  if (includeSecrets && tenantData.secretProjectId) {
    await addJobLog(jobId, 'INFO', 'Backing up secrets...');
    try {
      const provider = getSecretProvider(tenant.secretProvider);
      let secretsMap: Record<string, string> = {};

      if (provider instanceof InfisicalProvider) {
        secretsMap = await provider.getSecretsMap(tenantData.secretProjectId);
      } else {
        const secrets = await provider.getSecrets(tenantData.secretProjectId);
        for (const s of secrets) {
          secretsMap[s.key] = s.value;
        }
      }

      backupData.secrets = secretsMap;
      await addJobLog(jobId, 'INFO', `Backed up ${Object.keys(secretsMap).length} secrets`);
    } catch (secretError) {
      await addJobLog(jobId, 'WARN', `Failed to backup secrets: ${secretError}`);
    }
  }

  // Create VM snapshots if requested
  const vmSnapshots: { vmId: number; snapshotName: string; node: string }[] = [];
  if (includeVMSnapshots) {
    await addJobLog(jobId, 'INFO', 'Creating VM snapshots...');

    try {
      const proxmoxService = getProxmoxService();
      const snapshotTimestamp = new Date().toISOString().replace(/[:.]/g, '-');

      for (const resource of resources) {
        if (resource.vmId && resource.status === 'RUNNING') {
          const snapshotName = `backup-${snapshotTimestamp}`;
          await addJobLog(jobId, 'INFO', `Creating snapshot for VM ${resource.vmId}: ${snapshotName}`);

          try {
            const taskId = await proxmoxService.createVMSnapshot(
              resource.vmId,
              snapshotName,
              `Backup created by APEX Provisioner - Job ${jobId}`
            );

            // Wait for snapshot to complete
            const node = resource.proxmoxNode || tenantData.proxmoxNode;
            await proxmoxService.waitForTask(node, taskId);

            vmSnapshots.push({
              vmId: resource.vmId,
              snapshotName,
              node,
            });
            await addJobLog(jobId, 'INFO', `Snapshot created for VM ${resource.vmId}`);
          } catch (snapError) {
            await addJobLog(jobId, 'WARN', `Failed to create snapshot for VM ${resource.vmId}: ${snapError}`);
          }
        }
      }

      backupData.vmSnapshots = vmSnapshots;
    } catch (proxmoxError) {
      await addJobLog(jobId, 'WARN', `Failed to create VM snapshots: ${proxmoxError}`);
    }
  }

  // Generate backup ID and save to disk
  const backupId = `backup-${tenant.name}-${Date.now()}`;
  const backupDir = process.env.BACKUP_DIR || path.join(os.homedir(), '.apex-provisioner/backups');

  await fs.mkdir(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `${backupId}.json`);
  await fs.writeFile(backupPath, JSON.stringify(backupData, null, 2));

  const stats = await fs.stat(backupPath);

  await addJobLog(jobId, 'INFO', `Backup completed: ${backupId}`);
  await addJobLog(jobId, 'INFO', `Backup size: ${(stats.size / 1024).toFixed(2)} KB`);
  await addJobLog(jobId, 'INFO', `Backup path: ${backupPath}`);

  return {
    type: 'BACKUP',
    tenantId: tenant.id,
    backupId,
    backupPath,
    includesSecrets: includeSecrets,
    includesSnapshots: includeVMSnapshots,
    vmSnapshots: vmSnapshots.length,
    size: stats.size,
    message: 'Backup created successfully',
  };
}

/**
 * Handle restore from backup for a tenant
 */
async function handleRestore(
  tenant: { id: string; name: string; secretProvider: string },
  jobId: string,
  input?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const { getProxmoxService } = await import('../services/proxmox.js');
  const { getSecretProvider } = await import('../services/secrets/index.js');
  const fs = await import('fs/promises');
  const path = await import('path');
  const os = await import('os');

  const backupId = input?.backupId as string;
  const restoreSecrets = input?.restoreSecrets === true;
  const restoreVMSnapshots = input?.restoreVMSnapshots === true;

  if (!backupId) {
    throw new Error('backupId is required for restore');
  }

  const backupDir = process.env.BACKUP_DIR || path.join(os.homedir(), '.apex-provisioner/backups');
  const backupPath = path.join(backupDir, `${backupId}.json`);

  // Read backup file
  let backupData: Record<string, unknown>;
  try {
    const content = await fs.readFile(backupPath, 'utf-8');
    backupData = JSON.parse(content);
  } catch (readError) {
    throw new Error(`Failed to read backup file: ${readError}`);
  }

  await addJobLog(jobId, 'INFO', `Backup version: ${backupData.version}`);
  await addJobLog(jobId, 'INFO', `Backup created: ${backupData.createdAt}`);

  const restoredComponents: string[] = [];
  const deployment = backupData.deployment as any;

  // Restore deployment configuration
  if (deployment) {
    await addJobLog(jobId, 'INFO', 'Restoring deployment configuration...');

    const { dbConfig, webConfig, proxyConfig, id, createdAt, updatedAt, ...deploymentData } = deployment;

    // Delete existing deployment if exists
    await prisma.apexDeployment.deleteMany({
      where: { tenantId: tenant.id },
    });

    // Recreate deployment
    await prisma.apexDeployment.create({
      data: {
        ...deploymentData,
        tenantId: tenant.id,
        status: 'PENDING',
        dbConfig: dbConfig
          ? {
              create: {
                vmCores: dbConfig.vmCores,
                vmMemoryMb: dbConfig.vmMemoryMb,
                vmDiskGb: dbConfig.vmDiskGb,
                vmDataDiskGb: dbConfig.vmDataDiskGb,
                ipAddress: dbConfig.ipAddress,
                hostname: dbConfig.hostname,
                port: dbConfig.port,
                serviceName: dbConfig.serviceName,
                existingVmId: dbConfig.existingVmId,
              },
            }
          : undefined,
        webConfig: webConfig
          ? {
              create: {
                vmCores: webConfig.vmCores,
                vmMemoryMb: webConfig.vmMemoryMb,
                vmDiskGb: webConfig.vmDiskGb,
                ipAddress: webConfig.ipAddress,
                ordsEndpoint: webConfig.ordsEndpoint,
                existingVmId: webConfig.existingVmId,
              },
            }
          : undefined,
        proxyConfig: proxyConfig
          ? {
              create: {
                vmCores: proxyConfig.vmCores,
                vmMemoryMb: proxyConfig.vmMemoryMb,
                vmDiskGb: proxyConfig.vmDiskGb,
                ipAddress: proxyConfig.ipAddress,
                useSharedProxy: proxyConfig.useSharedProxy,
                sharedProxyIp: proxyConfig.sharedProxyIp,
                existingVmId: proxyConfig.existingVmId,
              },
            }
          : undefined,
      },
    });

    restoredComponents.push('deployment');
    await addJobLog(jobId, 'INFO', 'Deployment configuration restored');
  }

  // Restore secrets if requested
  const secrets = backupData.secrets as Record<string, string> | undefined;
  if (restoreSecrets && secrets) {
    await addJobLog(jobId, 'INFO', 'Restoring secrets...');

    const tenantData = await prisma.tenant.findUnique({
      where: { id: tenant.id },
    });

    if (tenantData?.secretProjectId) {
      try {
        const provider = getSecretProvider(tenant.secretProvider);

        for (const [key, value] of Object.entries(secrets)) {
          await provider.setSecret(tenantData.secretProjectId, key, value);
        }

        restoredComponents.push('secrets');
        await addJobLog(jobId, 'INFO', `Restored ${Object.keys(secrets).length} secrets`);
      } catch (secretError) {
        await addJobLog(jobId, 'WARN', `Failed to restore secrets: ${secretError}`);
      }
    }
  }

  // Restore VM snapshots if requested
  const vmSnapshots = backupData.vmSnapshots as { vmId: number; snapshotName: string; node: string }[] | undefined;
  if (restoreVMSnapshots && vmSnapshots && vmSnapshots.length > 0) {
    await addJobLog(jobId, 'INFO', 'Restoring VM snapshots...');

    try {
      const proxmoxService = getProxmoxService();

      for (const snapshot of vmSnapshots) {
        await addJobLog(jobId, 'INFO', `Restoring VM ${snapshot.vmId} to snapshot: ${snapshot.snapshotName}`);

        try {
          const taskId = await proxmoxService.restoreVMSnapshot(
            snapshot.vmId,
            snapshot.snapshotName,
            snapshot.node
          );

          await proxmoxService.waitForTask(snapshot.node, taskId);
          await addJobLog(jobId, 'INFO', `VM ${snapshot.vmId} restored to snapshot`);
        } catch (restoreError) {
          await addJobLog(jobId, 'WARN', `Failed to restore VM ${snapshot.vmId}: ${restoreError}`);
        }
      }

      restoredComponents.push('vmSnapshots');
    } catch (proxmoxError) {
      await addJobLog(jobId, 'WARN', `Failed to restore VM snapshots: ${proxmoxError}`);
    }
  }

  await addJobLog(jobId, 'INFO', `Restore completed. Components restored: ${restoredComponents.join(', ')}`);

  return {
    type: 'RESTORE',
    tenantId: tenant.id,
    backupId,
    restoredComponents,
    message: `Restored ${restoredComponents.length} components`,
  };
}

// Log worker events
provisioningWorker.on('completed', (job) => {
  console.log(`Job ${job.id} completed`);
});

provisioningWorker.on('failed', (job, err) => {
  console.error(`Job ${job?.id} failed:`, err.message);
});

/**
 * Handle workspace provisioning/destruction jobs
 */
async function handleWorkspaceJob(
  type: string,
  jobId: string,
  input?: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const { getWorkspaceProvisioner } = await import('../services/workspace-provisioner.js');
  const provisioner = getWorkspaceProvisioner();

  const workspaceId = input?.workspaceId as string;
  if (!workspaceId) {
    throw new Error('workspaceId is required for workspace jobs');
  }

  if (type === 'WORKSPACE_DESTROY') {
    await provisioner.destroy(workspaceId, async (level, message) => {
      await addJobLog(jobId, level, message);
    });

    // Update related request status
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { request: true },
    });
    if (workspace?.request) {
      await prisma.workspaceRequest.update({
        where: { id: workspace.request.id },
        data: { status: 'COMPLETED' },
      });
    }

    return { type, workspaceId, message: 'Workspace destroyed' };
  }

  // Provision (LITE or FULL)
  const plan = (input?.plan as string) === 'FULL' ? 'FULL' as const : 'LITE' as const;
  const result = await provisioner.provision({
    jobId,
    workspaceId,
    plan,
    onLog: async (level, message) => {
      await addJobLog(jobId, level, message);
    },
  });

  if (!result.success) {
    // Update request status to FAILED
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { request: true },
    });
    if (workspace?.request) {
      await prisma.workspaceRequest.update({
        where: { id: workspace.request.id },
        data: { status: 'FAILED' },
      });
      // Notify requester of failure
      sendWorkspaceRequestEmail(workspace.request.id, 'FAILED').catch(() => {});
    }
    throw new Error(result.error || 'Workspace provisioning failed');
  }

  // Update request status to COMPLETED
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    include: { request: true },
  });
  if (workspace?.request) {
    await prisma.workspaceRequest.update({
      where: { id: workspace.request.id },
      data: { status: 'COMPLETED' },
    });
    // Notify requester that workspace is ready
    sendWorkspaceRequestEmail(workspace.request.id, 'COMPLETED').catch(() => {});
  }

  // Audit: workspace created
  await audit(
    { userId: undefined, userEmail: 'system', ipAddress: 'queue-worker' },
    {
      action: 'WORKSPACE_CREATED',
      resource: 'workspace',
      resourceId: workspaceId,
      details: { plan, jobId },
    }
  );

  return { type, workspaceId, plan, message: 'Workspace provisioned successfully' };
}

export { addJobLog };
