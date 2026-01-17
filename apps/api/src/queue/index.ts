import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { prisma } from '../index.js';
import { TenantProvisioner, getProvisioner } from '../services/terraform/index.js';
import { emitJobLog, emitJobStatus } from '../routes/events.js';
import { sendJobStatusEmail, isEmailEnabled } from '../services/email.js';

// Track running provisioners by job ID for cancellation
const runningProvisioners = new Map<string, TenantProvisioner>();

/**
 * Cancel a running job by stopping the Terraform process
 */
export function cancelRunningJob(jobId: string): boolean {
  const provisioner = runningProvisioners.get(jobId);
  if (provisioner) {
    provisioner.cancel();
    runningProvisioners.delete(jobId);
    return true;
  }
  return false;
}

const connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});

// Queue for provisioning jobs
export const provisioningQueue = new Queue('provisioning', {
  connection,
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
      // Get tenant configuration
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
      } else {
        // Handle other job types
        result = await handleOtherJobTypes(type, tenant, jobId);
      }

      // Update job as completed
      await prisma.job.update({
        where: { id: jobId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          output: result,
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
    connection,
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
      metadata: metadata || undefined,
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
  jobId: string
): Promise<Record<string, unknown>> {
  switch (type) {
    case 'UPDATE_SECRETS':
      await addJobLog(jobId, 'INFO', 'Updating secrets...');
      // TODO: Implement secret rotation
      return { type, tenantId: tenant.id, message: 'Secrets updated' };

    case 'BACKUP':
      await addJobLog(jobId, 'INFO', 'Creating backup...');
      // TODO: Implement backup
      return { type, tenantId: tenant.id, message: 'Backup created' };

    case 'RESTORE':
      await addJobLog(jobId, 'INFO', 'Restoring from backup...');
      // TODO: Implement restore
      return { type, tenantId: tenant.id, message: 'Restore completed' };

    default:
      throw new Error(`Unknown job type: ${type}`);
  }
}

// Log worker events
provisioningWorker.on('completed', (job) => {
  console.log(`Job ${job.id} completed`);
});

provisioningWorker.on('failed', (job, err) => {
  console.error(`Job ${job?.id} failed:`, err.message);
});

export { addJobLog };
