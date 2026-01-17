import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { prisma } from '../index.js';

const connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});

// Queue for provisioning jobs
export const provisioningQueue = new Queue('provisioning', {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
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
    const { jobId, tenantId, type, input } = job.data;

    console.log(`Processing job ${jobId} (${type}) for tenant ${tenantId}`);

    // Update job status to RUNNING
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: 'RUNNING',
        startedAt: new Date(),
      },
    });

    // Add initial log
    await addJobLog(jobId, 'INFO', `Starting ${type} job`);

    try {
      // Get tenant configuration
      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
      });

      if (!tenant) {
        throw new Error('Tenant not found');
      }

      // Execute provisioning based on type
      const result = await executeProvisioning(type, tenant, input || {}, jobId);

      // Update job as completed
      await prisma.job.update({
        where: { id: jobId },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          output: result,
        },
      });

      await addJobLog(jobId, 'INFO', `Job completed successfully`);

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

      throw error;
    }
  },
  {
    connection,
    concurrency: 2, // Process 2 jobs at a time
  }
);

// Helper to add job logs
async function addJobLog(
  jobId: string,
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR',
  message: string,
  metadata?: Record<string, unknown>
) {
  await prisma.jobLog.create({
    data: {
      jobId,
      level,
      message,
      metadata: metadata || undefined,
    },
  });
}

// Placeholder for actual provisioning logic
async function executeProvisioning(
  type: string,
  tenant: { id: string; name: string; secretProvider: string; networkPrefix: string; vmIdOffset: number },
  input: Record<string, unknown>,
  jobId: string
): Promise<Record<string, unknown>> {
  await addJobLog(jobId, 'INFO', `Tenant: ${tenant.name}, Provider: ${tenant.secretProvider}`);
  await addJobLog(jobId, 'INFO', `Network: ${tenant.networkPrefix}.0/24, VM offset: ${tenant.vmIdOffset}`);

  // TODO: Implement actual provisioning logic
  // This will call the terraform/tofu scripts with tenant-specific configuration
  switch (type) {
    case 'PROVISION_FULL':
      await addJobLog(jobId, 'INFO', 'Would provision full stack (proxy + web + db)');
      // await runTerraform(tenant, 'apply', jobId);
      break;

    case 'PROVISION_DB':
      await addJobLog(jobId, 'INFO', 'Would provision DB VM only');
      break;

    case 'PROVISION_WEB':
      await addJobLog(jobId, 'INFO', 'Would provision Web VM only');
      break;

    case 'PROVISION_PROXY':
      await addJobLog(jobId, 'INFO', 'Would provision Proxy VM only');
      break;

    case 'DESTROY':
      await addJobLog(jobId, 'INFO', 'Would destroy infrastructure');
      // await runTerraform(tenant, 'destroy', jobId);
      break;

    case 'UPDATE_SECRETS':
      await addJobLog(jobId, 'INFO', 'Would update secrets');
      break;

    default:
      throw new Error(`Unknown job type: ${type}`);
  }

  return {
    type,
    tenantId: tenant.id,
    completedAt: new Date().toISOString(),
  };
}

// Log worker events
provisioningWorker.on('completed', (job) => {
  console.log(`Job ${job.id} completed`);
});

provisioningWorker.on('failed', (job, err) => {
  console.error(`Job ${job?.id} failed:`, err.message);
});

export { addJobLog };
