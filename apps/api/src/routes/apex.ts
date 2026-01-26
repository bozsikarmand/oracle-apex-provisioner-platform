import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../index.js';
import { requireRole, requireTenantAccess } from '../middleware/auth.js';
import { auditRequest } from '../services/audit.js';
import {
  getSecretProvider,
  isProviderAvailable,
  InfisicalProvider,
} from '../services/secrets/index.js';
import { provisioningQueue } from '../queue/index.js';
import {
  CreateApexDeploymentSchema,
  UpdateApexDeploymentSchema,
  StartApexDeploymentSchema,
  ApexDeploymentOptions,
} from '@apex-provisioner/shared';
import { getDeploymentPlanner, Architecture, VMRole } from '../services/deployment/planner.js';

export const apexRouter: Router = Router();

// ============================================
// GET /options - Available deployment options
// ============================================
apexRouter.get('/options', async (_req, res) => {
  const options: ApexDeploymentOptions = {
    architectures: [
      {
        value: 'MULTI_VM',
        label: 'Multi-VM (Recommended)',
        description: 'Separate VMs for Database, Web, and Proxy',
      },
      {
        value: 'SINGLE_VM',
        label: 'Single VM (All-in-One)',
        description: 'All components on one machine - good for dev/test',
      },
    ],
    ordsServerTypes: [
      {
        value: 'TOMCAT',
        label: 'Apache Tomcat 9 (Recommended)',
        description: 'ORDS deployed as WAR in Tomcat servlet container',
      },
      {
        value: 'STANDALONE',
        label: 'Standalone ORDS',
        description: 'Java-based standalone ORDS server - simpler setup',
      },
    ],
    oracleVersions: [
      {
        value: 'ORACLE_26AI',
        label: 'Oracle 26ai Free',
        description: 'Latest version with AI features',
      },
      {
        value: 'ORACLE_23AI',
        label: 'Oracle 23ai Free',
        description: 'Previous AI-enabled version',
      },
      {
        value: 'ORACLE_21C',
        label: 'Oracle 21c XE',
        description: 'Express Edition',
      },
      {
        value: 'ORACLE_19C',
        label: 'Oracle 19c',
        description: 'Long-term support',
      },
    ],
    oracleEditions: [
      {
        value: 'free',
        label: 'Free',
        description: 'Oracle Free tier, up to 12GB RAM',
      },
      {
        value: 'xe',
        label: 'Express Edition (XE)',
        description: 'Express Edition with some limitations',
      },
    ],
    apexVersions: [
      { value: '24.2', label: 'APEX 24.2 (Latest)' },
      { value: '24.1', label: 'APEX 24.1' },
      { value: '23.2', label: 'APEX 23.2' },
      { value: '23.1', label: 'APEX 23.1 (LTS)' },
    ],
  };

  res.json(options);
});

// ============================================
// GET /deployment/:tenantId - Get deployment config
// ============================================
apexRouter.get('/deployment/:tenantId', requireTenantAccess, async (req, res) => {
  try {
    const deployment = await prisma.apexDeployment.findUnique({
      where: { tenantId: req.params.tenantId as string },
      include: {
        dbConfig: true,
        webConfig: true,
        proxyConfig: true,
        tenant: {
          select: {
            id: true,
            name: true,
            email: true,
            status: true,
          },
        },
      },
    });

    if (!deployment) {
      return res.status(404).json({ error: 'No APEX deployment configured for this tenant' });
    }

    res.json(deployment);
  } catch (error) {
    console.error('Failed to get APEX deployment:', error);
    res.status(500).json({ error: 'Failed to get deployment' });
  }
});

// ============================================
// POST /deployment - Create new deployment config
// ============================================
apexRouter.post('/deployment', requireRole('ADMIN'), async (req, res) => {
  try {
    const data = CreateApexDeploymentSchema.parse(req.body);

    // Verify tenant exists and is active
    const tenant = await prisma.tenant.findUnique({
      where: { id: data.tenantId },
    });

    if (!tenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    if (tenant.status !== 'ACTIVE') {
      return res.status(400).json({ error: 'Tenant must be active to create deployment' });
    }

    // Check if deployment already exists
    const existing = await prisma.apexDeployment.findUnique({
      where: { tenantId: data.tenantId },
    });

    if (existing) {
      return res.status(400).json({
        error: 'Deployment already exists for this tenant. Use PATCH to update.',
        existingId: existing.id,
      });
    }

    // Determine component sources
    const dbSource = data.dbConfig?.source || 'NEW';
    const webSource = data.webConfig?.source || 'NEW';
    const proxySource = data.proxyConfig?.source || 'NEW';

    // Create deployment with nested configs
    const deployment = await prisma.apexDeployment.create({
      data: {
        tenantId: data.tenantId,
        architecture: data.architecture,
        ordsServerType: data.ordsServerType,
        oracleVersion: data.oracleVersion,
        oracleEdition: data.oracleEdition,
        apexVersion: data.apexVersion,
        ordsVersion: data.ordsVersion,
        tomcatVersion: data.tomcatVersion,
        dbSource,
        webSource,
        proxySource,
        privateNetworkBridge: data.privateNetworkBridge,
        privateNetworkSubnet: data.privateNetworkSubnet,
        vmNamePrefix: data.vmNamePrefix,
        domain: data.domain,
        useCloudflare: data.useCloudflare,
        enableLandingPage: data.enableLandingPage,
        warpAccessEnabled: data.warpAccessEnabled,
        workspaceName: data.workspaceName,
        adminEmail: data.adminEmail,
        enableLibSchema: data.enableLibSchema,
        enablePortfolioApi: data.enablePortfolioApi,
        status: 'CONFIGURING',
        dbConfig: data.dbConfig
          ? {
              create: {
                vmCores: data.dbConfig.vmCores,
                vmMemoryMb: data.dbConfig.vmMemoryMb,
                vmDiskGb: data.dbConfig.vmDiskGb,
                vmDataDiskGb: data.dbConfig.vmDataDiskGb,
                ipAddress: data.dbConfig.ipAddress,
                hostname: data.dbConfig.hostname,
                port: data.dbConfig.port,
                serviceName: data.dbConfig.serviceName,
                existingVmId: data.dbConfig.existingVmId,
              },
            }
          : undefined,
        webConfig: data.webConfig
          ? {
              create: {
                vmCores: data.webConfig.vmCores,
                vmMemoryMb: data.webConfig.vmMemoryMb,
                vmDiskGb: data.webConfig.vmDiskGb,
                ipAddress: data.webConfig.ipAddress,
                ordsEndpoint: data.webConfig.ordsEndpoint,
                existingVmId: data.webConfig.existingVmId,
              },
            }
          : undefined,
        proxyConfig: data.proxyConfig
          ? {
              create: {
                vmCores: data.proxyConfig.vmCores,
                vmMemoryMb: data.proxyConfig.vmMemoryMb,
                vmDiskGb: data.proxyConfig.vmDiskGb,
                ipAddress: data.proxyConfig.ipAddress,
                useSharedProxy: data.proxyConfig.useSharedProxy,
                sharedProxyIp: data.proxyConfig.sharedProxyIp,
                existingVmId: data.proxyConfig.existingVmId,
              },
            }
          : undefined,
      },
      include: {
        dbConfig: true,
        webConfig: true,
        proxyConfig: true,
      },
    });

    // Initialize secrets in Infisical if using infisical provider
    if (tenant.secretProvider === 'infisical' && tenant.secretProjectId) {
      try {
        const provider = getSecretProvider('infisical') as InfisicalProvider;

        const secretConfig = {
          generateSysPassword: dbSource === 'NEW',
          generateApexAdmin: dbSource === 'NEW',
          generateOrdsPasswords: webSource === 'NEW',
          generateWorkspacePasswords: !!data.workspaceName,
          generateLibPasswords: data.enableLibSchema,
          generatePortfolioPassword: data.enablePortfolioApi,
          customSecrets: {} as Record<string, string>,
        };

        // Add Cloudflare token if provided
        if (data.useCloudflare && data.cloudflareTunnelToken) {
          secretConfig.customSecrets['cloudflare-tunnel-token'] = data.cloudflareTunnelToken;
        }

        await provider.initializeApexDeploymentSecrets(tenant.secretProjectId, secretConfig);
      } catch (secretError) {
        console.error('Failed to initialize APEX secrets:', secretError);
        // Don't fail deployment creation, secrets can be added later
      }
    }

    // Update status to PENDING (ready for deployment)
    await prisma.apexDeployment.update({
      where: { id: deployment.id },
      data: { status: 'PENDING' },
    });

    // Audit log
    await auditRequest(req, {
      action: 'TENANT_UPDATED',
      resource: 'apex_deployment',
      resourceId: deployment.id,
      details: {
        tenantId: data.tenantId,
        architecture: data.architecture,
        oracleVersion: data.oracleVersion,
      },
    });

    // Fetch updated deployment
    const result = await prisma.apexDeployment.findUnique({
      where: { id: deployment.id },
      include: {
        dbConfig: true,
        webConfig: true,
        proxyConfig: true,
      },
    });

    res.status(201).json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to create APEX deployment:', error);
    res.status(500).json({
      error: 'Failed to create deployment',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

// ============================================
// PATCH /deployment/:tenantId - Update deployment
// ============================================
apexRouter.patch('/deployment/:tenantId', requireRole('ADMIN'), async (req, res) => {
  try {
    const tenantId = req.params.tenantId as string;
    const data = UpdateApexDeploymentSchema.parse(req.body);

    const existing = await prisma.apexDeployment.findUnique({
      where: { tenantId },
      include: {
        dbConfig: true,
        webConfig: true,
        proxyConfig: true,
      },
    });

    if (!existing) {
      return res.status(404).json({ error: 'No deployment found for this tenant' });
    }

    // Don't allow updates if deploying
    if (existing.status === 'DEPLOYING') {
      return res.status(400).json({ error: 'Cannot update deployment while deploying' });
    }

    // Update deployment
    const deployment = await prisma.apexDeployment.update({
      where: { tenantId },
      data: {
        architecture: data.architecture,
        ordsServerType: data.ordsServerType,
        oracleVersion: data.oracleVersion,
        oracleEdition: data.oracleEdition,
        apexVersion: data.apexVersion,
        ordsVersion: data.ordsVersion,
        tomcatVersion: data.tomcatVersion,
        privateNetworkBridge: data.privateNetworkBridge,
        privateNetworkSubnet: data.privateNetworkSubnet,
        vmNamePrefix: data.vmNamePrefix,
        domain: data.domain,
        useCloudflare: data.useCloudflare,
        enableLandingPage: data.enableLandingPage,
        warpAccessEnabled: data.warpAccessEnabled,
        workspaceName: data.workspaceName,
        adminEmail: data.adminEmail,
        enableLibSchema: data.enableLibSchema,
        enablePortfolioApi: data.enablePortfolioApi,
        dbConfig: data.dbConfig
          ? {
              upsert: {
                create: {
                  vmCores: data.dbConfig.vmCores ?? 4,
                  vmMemoryMb: data.dbConfig.vmMemoryMb ?? 16384,
                  vmDiskGb: data.dbConfig.vmDiskGb ?? 50,
                  vmDataDiskGb: data.dbConfig.vmDataDiskGb ?? 100,
                  ipAddress: data.dbConfig.ipAddress,
                  hostname: data.dbConfig.hostname,
                  port: data.dbConfig.port,
                  serviceName: data.dbConfig.serviceName,
                  existingVmId: data.dbConfig.existingVmId,
                },
                update: {
                  vmCores: data.dbConfig.vmCores,
                  vmMemoryMb: data.dbConfig.vmMemoryMb,
                  vmDiskGb: data.dbConfig.vmDiskGb,
                  vmDataDiskGb: data.dbConfig.vmDataDiskGb,
                  ipAddress: data.dbConfig.ipAddress,
                  hostname: data.dbConfig.hostname,
                  port: data.dbConfig.port,
                  serviceName: data.dbConfig.serviceName,
                  existingVmId: data.dbConfig.existingVmId,
                },
              },
            }
          : undefined,
        webConfig: data.webConfig
          ? {
              upsert: {
                create: {
                  vmCores: data.webConfig.vmCores ?? 2,
                  vmMemoryMb: data.webConfig.vmMemoryMb ?? 4096,
                  vmDiskGb: data.webConfig.vmDiskGb ?? 30,
                  ipAddress: data.webConfig.ipAddress,
                  ordsEndpoint: data.webConfig.ordsEndpoint,
                  existingVmId: data.webConfig.existingVmId,
                },
                update: {
                  vmCores: data.webConfig.vmCores,
                  vmMemoryMb: data.webConfig.vmMemoryMb,
                  vmDiskGb: data.webConfig.vmDiskGb,
                  ipAddress: data.webConfig.ipAddress,
                  ordsEndpoint: data.webConfig.ordsEndpoint,
                  existingVmId: data.webConfig.existingVmId,
                },
              },
            }
          : undefined,
        proxyConfig: data.proxyConfig
          ? {
              upsert: {
                create: {
                  vmCores: data.proxyConfig.vmCores ?? 1,
                  vmMemoryMb: data.proxyConfig.vmMemoryMb ?? 1024,
                  vmDiskGb: data.proxyConfig.vmDiskGb ?? 20,
                  ipAddress: data.proxyConfig.ipAddress,
                  useSharedProxy: data.proxyConfig.useSharedProxy,
                  sharedProxyIp: data.proxyConfig.sharedProxyIp,
                  existingVmId: data.proxyConfig.existingVmId,
                },
                update: {
                  vmCores: data.proxyConfig.vmCores,
                  vmMemoryMb: data.proxyConfig.vmMemoryMb,
                  vmDiskGb: data.proxyConfig.vmDiskGb,
                  ipAddress: data.proxyConfig.ipAddress,
                  useSharedProxy: data.proxyConfig.useSharedProxy,
                  sharedProxyIp: data.proxyConfig.sharedProxyIp,
                  existingVmId: data.proxyConfig.existingVmId,
                },
              },
            }
          : undefined,
      },
      include: {
        dbConfig: true,
        webConfig: true,
        proxyConfig: true,
      },
    });

    // Audit log
    await auditRequest(req, {
      action: 'TENANT_UPDATED',
      resource: 'apex_deployment',
      resourceId: deployment.id,
      details: data,
    });

    res.json(deployment);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to update APEX deployment:', error);
    res.status(500).json({ error: 'Failed to update deployment' });
  }
});

// ============================================
// POST /deployment/:tenantId/deploy - Start deployment
// ============================================
apexRouter.post('/deployment/:tenantId/deploy', requireRole('ADMIN'), async (req, res) => {
  try {
    const tenantId = req.params.tenantId as string;
    const { deployType } = StartApexDeploymentSchema.parse(req.body);

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
    });

    if (!tenant) {
      return res.status(404).json({ error: 'Tenant not found' });
    }

    const deployment = await prisma.apexDeployment.findUnique({
      where: { tenantId },
      include: {
        dbConfig: true,
        webConfig: true,
        proxyConfig: true,
      },
    });

    if (!deployment) {
      return res.status(404).json({ error: 'No deployment configured for this tenant' });
    }

    if (deployment.status === 'DEPLOYING') {
      return res.status(400).json({ error: 'Deployment already in progress' });
    }

    // Map deploy type to job type
    const jobTypeMap: Record<string, string> = {
      FULL: 'APEX_DEPLOY_FULL',
      DB: 'APEX_DEPLOY_DB',
      WEB: 'APEX_DEPLOY_WEB',
      CONFIGURE: 'APEX_CONFIGURE',
    };

    const jobType = jobTypeMap[deployType] || 'APEX_DEPLOY_FULL';

    // Create job
    const job = await prisma.job.create({
      data: {
        tenantId,
        type: jobType as any,
        input: {
          deploymentId: deployment.id,
          deployType,
          architecture: deployment.architecture,
          ordsServerType: deployment.ordsServerType,
          oracleVersion: deployment.oracleVersion,
          oracleEdition: deployment.oracleEdition,
          apexVersion: deployment.apexVersion,
          ordsVersion: deployment.ordsVersion,
          tomcatVersion: deployment.tomcatVersion,
        },
        status: 'QUEUED',
      },
    });

    // Queue the job
    await provisioningQueue.add(jobType, {
      jobId: job.id,
      tenantId,
      type: jobType,
      input: {
        deploymentId: deployment.id,
        deployType,
      },
    });

    // Update deployment status
    await prisma.apexDeployment.update({
      where: { id: deployment.id },
      data: { status: 'DEPLOYING' },
    });

    // Audit log
    await auditRequest(req, {
      action: 'JOB_CREATED',
      resource: 'job',
      resourceId: job.id,
      details: { tenantId, type: jobType, deployType },
    });

    res.status(201).json(job);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to start APEX deployment:', error);
    res.status(500).json({ error: 'Failed to start deployment' });
  }
});

// ============================================
// DELETE /deployment/:tenantId - Delete deployment config
// ============================================
apexRouter.delete('/deployment/:tenantId', requireRole('ADMIN'), async (req, res) => {
  try {
    const tenantId = req.params.tenantId as string;
    const deployment = await prisma.apexDeployment.findUnique({
      where: { tenantId },
    });

    if (!deployment) {
      return res.status(404).json({ error: 'No deployment found' });
    }

    if (deployment.status === 'DEPLOYING') {
      return res.status(400).json({ error: 'Cannot delete deployment while deploying' });
    }

    // Delete deployment (cascades to configs)
    await prisma.apexDeployment.delete({
      where: { tenantId },
    });

    // Audit log
    await auditRequest(req, {
      action: 'TENANT_DELETED',
      resource: 'apex_deployment',
      resourceId: deployment.id,
      details: { tenantId },
    });

    res.status(204).send();
  } catch (error) {
    console.error('Failed to delete APEX deployment:', error);
    res.status(500).json({ error: 'Failed to delete deployment' });
  }
});

// ============================================
// GET /deployments - List all APEX deployments
// ============================================
apexRouter.get('/deployments', requireRole('ADMIN'), async (req, res) => {
  try {
    const deployments = await prisma.apexDeployment.findMany({
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            email: true,
            status: true,
          },
        },
        dbConfig: true,
        webConfig: true,
        proxyConfig: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(deployments);
  } catch (error) {
    console.error('Failed to list APEX deployments:', error);
    res.status(500).json({ error: 'Failed to list deployments' });
  }
});

// ============================================
// GET /plan/analyze - Analyze existing VMs for deployment
// ============================================
apexRouter.get('/plan/analyze', requireRole('ADMIN'), async (_req, res) => {
  try {
    const planner = getDeploymentPlanner();
    const analyses = await planner.analyzeExistingVMs();

    res.json(analyses);
  } catch (error) {
    console.error('Failed to analyze VMs:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to analyze VMs',
    });
  }
});

// ============================================
// POST /plan - Create a deployment plan
// ============================================
const CreateDeploymentPlanSchema = z.object({
  architecture: z.enum(['all-in-one', 'separate']),
  tenantName: z.string().min(1),
  selectedVMs: z
    .array(
      z.object({
        vmid: z.number(),
        role: z.enum(['web', 'db', 'proxy', 'all-in-one']),
      })
    )
    .optional(),
});

apexRouter.post('/plan', requireRole('ADMIN'), async (req, res) => {
  try {
    const data = CreateDeploymentPlanSchema.parse(req.body);

    const planner = getDeploymentPlanner();
    const plan = await planner.createPlan({
      architecture: data.architecture as Architecture,
      tenantName: data.tenantName,
      selectedVMs: data.selectedVMs as { vmid: number; role: VMRole }[] | undefined,
    });

    res.json(plan);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation failed', details: error.errors });
    }
    console.error('Failed to create deployment plan:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to create plan',
    });
  }
});

// ============================================
// GET /plan/specs/:role - Get specs for a role
// ============================================
apexRouter.get('/plan/specs/:role', requireRole('ADMIN'), async (req, res) => {
  try {
    const role = req.params.role as string;
    const validRoles = ['web', 'db', 'proxy', 'all-in-one'];

    if (!validRoles.includes(role)) {
      return res.status(400).json({ error: `Invalid role. Must be one of: ${validRoles.join(', ')}` });
    }

    const planner = getDeploymentPlanner();
    const specs = planner.getSpecsForRole(role as VMRole);

    res.json(specs);
  } catch (error) {
    console.error('Failed to get specs:', error);
    res.status(500).json({ error: 'Failed to get specs' });
  }
});
