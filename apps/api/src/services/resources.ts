import { ResourceType, ResourceStatus, Prisma } from '@prisma/client';
import { prisma } from '../index.js';

interface CreateResourceInput {
  tenantId: string;
  type: ResourceType;
  name: string;
  vmId?: number;
  ipAddress?: string;
  proxmoxNode?: string;
  proxmoxVmName?: string;
  jobId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Create or update a resource for a tenant
 */
export async function upsertResource(input: CreateResourceInput) {
  return prisma.resource.upsert({
    where: {
      tenantId_type: {
        tenantId: input.tenantId,
        type: input.type,
      },
    },
    create: {
      tenantId: input.tenantId,
      type: input.type,
      name: input.name,
      vmId: input.vmId,
      ipAddress: input.ipAddress,
      proxmoxNode: input.proxmoxNode,
      proxmoxVmName: input.proxmoxVmName,
      jobId: input.jobId,
      metadata: (input.metadata as Prisma.InputJsonValue) || undefined,
      status: 'CREATING',
    },
    update: {
      name: input.name,
      vmId: input.vmId,
      ipAddress: input.ipAddress,
      proxmoxNode: input.proxmoxNode,
      proxmoxVmName: input.proxmoxVmName,
      jobId: input.jobId,
      metadata: (input.metadata as Prisma.InputJsonValue) || undefined,
      status: 'CREATING',
    },
  });
}

/**
 * Update resource status
 */
export async function updateResourceStatus(
  tenantId: string,
  type: ResourceType,
  status: ResourceStatus,
  metadata?: Record<string, unknown>
) {
  return prisma.resource.update({
    where: {
      tenantId_type: {
        tenantId,
        type,
      },
    },
    data: {
      status,
      ...(metadata && { metadata: metadata as Prisma.InputJsonValue }),
    },
  });
}

/**
 * Mark all resources for a tenant as destroyed
 */
export async function destroyTenantResources(tenantId: string) {
  return prisma.resource.updateMany({
    where: { tenantId },
    data: { status: 'DESTROYED' },
  });
}

/**
 * Get all resources for a tenant
 */
export async function getTenantResources(tenantId: string) {
  return prisma.resource.findMany({
    where: { tenantId },
    orderBy: { type: 'asc' },
  });
}

/**
 * Initialize resources for a new tenant based on provisioning type
 */
export async function initializeTenantResources(
  tenantId: string,
  tenant: { name: string; networkPrefix: string; vmIdOffset: number; proxmoxNode: string },
  jobId: string,
  provisionType: string
) {
  const resources: CreateResourceInput[] = [];

  const shouldCreateProxy = provisionType === 'PROVISION_FULL' || provisionType === 'PROVISION_PROXY';
  const shouldCreateWeb = provisionType === 'PROVISION_FULL' || provisionType === 'PROVISION_WEB';
  const shouldCreateDb = provisionType === 'PROVISION_FULL' || provisionType === 'PROVISION_DB';

  if (shouldCreateProxy) {
    resources.push({
      tenantId,
      type: 'VM_PROXY',
      name: `${tenant.name}-proxy`,
      vmId: tenant.vmIdOffset + 10,
      ipAddress: `${tenant.networkPrefix}.10`,
      proxmoxNode: tenant.proxmoxNode,
      proxmoxVmName: `${tenant.name.toLowerCase().replace(/\s+/g, '-')}-proxy`,
      jobId,
    });
  }

  if (shouldCreateWeb) {
    resources.push({
      tenantId,
      type: 'VM_WEB',
      name: `${tenant.name}-web`,
      vmId: tenant.vmIdOffset + 20,
      ipAddress: `${tenant.networkPrefix}.20`,
      proxmoxNode: tenant.proxmoxNode,
      proxmoxVmName: `${tenant.name.toLowerCase().replace(/\s+/g, '-')}-web`,
      jobId,
    });
  }

  if (shouldCreateDb) {
    resources.push({
      tenantId,
      type: 'VM_DB',
      name: `${tenant.name}-db`,
      vmId: tenant.vmIdOffset + 30,
      ipAddress: `${tenant.networkPrefix}.30`,
      proxmoxNode: tenant.proxmoxNode,
      proxmoxVmName: `${tenant.name.toLowerCase().replace(/\s+/g, '-')}-db`,
      jobId,
    });
  }

  // Create all resources
  for (const resource of resources) {
    await upsertResource(resource);
  }

  return resources;
}
