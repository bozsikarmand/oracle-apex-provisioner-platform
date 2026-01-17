import { TerraformRunner, LogEntry } from './runner.js';
import { getSecretProvider } from '../secrets/index.js';
import { prisma } from '../../index.js';
import {
  initializeTenantResources,
  updateResourceStatus,
  destroyTenantResources,
} from '../resources.js';
import * as path from 'path';
import * as os from 'os';

export type LogCallback = (level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR', message: string) => Promise<void>;

export interface ProvisioningConfig {
  tenantId: string;
  jobId: string;
  type: 'PROVISION_FULL' | 'PROVISION_DB' | 'PROVISION_WEB' | 'PROVISION_PROXY' | 'DESTROY';
  onLog?: LogCallback;
}

export interface ProvisioningResult {
  success: boolean;
  outputs?: Record<string, any>;
  error?: string;
}

/**
 * Provisioner service that orchestrates Terraform runs for tenants
 */
export class TenantProvisioner {
  private runner: TerraformRunner;

  constructor() {
    const repoPath = process.env.TERRAFORM_REPO_PATH || '/opt/oracle-apex-prod';
    const workDir = process.env.TERRAFORM_WORK_DIR || path.join(os.tmpdir(), 'apex-provisioner');

    this.runner = new TerraformRunner({
      repoPath,
      workDir,
      env: {},
    });
  }

  /**
   * Provision infrastructure for a tenant
   */
  async provision(config: ProvisioningConfig): Promise<ProvisioningResult> {
    const { tenantId, jobId, type, onLog } = config;

    // Get tenant info
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
    });

    if (!tenant) {
      return { success: false, error: 'Tenant not found' };
    }

    if (!tenant.secretProjectId) {
      return { success: false, error: 'Tenant has no secret project configured' };
    }

    // Get secrets from provider
    const provider = getSecretProvider(tenant.secretProvider);
    const secrets = await provider.getSecrets(tenant.secretProjectId);

    const secretsMap: Record<string, string> = {};
    for (const s of secrets) {
      secretsMap[s.key] = s.value;
    }

    // Log helper - use callback if provided, otherwise fallback to direct DB insert
    const log: LogCallback = onLog || (async (level, message) => {
      await prisma.jobLog.create({
        data: { jobId, level, message },
      });
    });

    // Setup log streaming
    this.runner.on('log', async (entry: LogEntry) => {
      await log(entry.level, entry.message);
    });

    try {
      await log('INFO', `Starting ${type} for tenant ${tenant.name}`);

      // Initialize resource tracking (if not destroy)
      if (type !== 'DESTROY') {
        await log('INFO', 'Initializing resource tracking...');
        await initializeTenantResources(tenantId, tenant, jobId, type);
      }

      // Prepare workspace
      const workspacePath = await this.runner.prepareWorkspace(tenantId);
      await log('INFO', `Workspace prepared at ${workspacePath}`);

      // Build terraform variables
      const tfvars = this.buildTfvars(tenant, secretsMap, type);
      await this.runner.writeTfvars(workspacePath, tfvars);
      await log('INFO', 'Terraform variables written');

      // Run terraform init
      await log('INFO', 'Running terraform init...');
      const initResult = await this.runner.init(workspacePath);
      if (!initResult.success) {
        return { success: false, error: `Init failed: ${initResult.error}` };
      }

      if (type === 'DESTROY') {
        // Mark resources as destroying
        await log('INFO', 'Marking resources for destruction...');
        await prisma.resource.updateMany({
          where: { tenantId },
          data: { status: 'DESTROYING' },
        });

        // Run terraform destroy
        await log('INFO', 'Running terraform destroy...');
        const destroyResult = await this.runner.destroy(workspacePath);
        if (!destroyResult.success) {
          // Mark as error on failure
          await prisma.resource.updateMany({
            where: { tenantId },
            data: { status: 'ERROR' },
          });
          return { success: false, error: `Destroy failed: ${destroyResult.error}` };
        }

        // Mark all resources as destroyed
        await destroyTenantResources(tenantId);
        await log('INFO', 'Infrastructure destroyed successfully');
        return { success: true };
      } else {
        // Run terraform plan
        await log('INFO', 'Running terraform plan...');
        const planResult = await this.runner.plan(workspacePath);
        if (!planResult.success) {
          // Mark resources as error
          await this.updateResourcesStatus(tenantId, type, 'ERROR');
          return { success: false, error: `Plan failed: ${planResult.error}` };
        }

        // Run terraform apply
        await log('INFO', 'Running terraform apply...');
        const applyResult = await this.runner.apply(workspacePath);
        if (!applyResult.success) {
          // Mark resources as error
          await this.updateResourcesStatus(tenantId, type, 'ERROR');
          return { success: false, error: `Apply failed: ${applyResult.error}` };
        }

        // Get outputs
        const outputs = await this.runner.getOutput(workspacePath);

        // Mark resources as running
        await this.updateResourcesStatus(tenantId, type, 'RUNNING');
        await log('INFO', 'Infrastructure provisioned successfully');

        return { success: true, outputs };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      await log('ERROR', `Provisioning failed: ${message}`);
      return { success: false, error: message };
    }
  }

  /**
   * Build terraform variables for the tenant
   */
  private buildTfvars(
    tenant: {
      id: string;
      name: string;
      proxmoxNode: string;
      networkPrefix: string;
      vmIdOffset: number;
    },
    secrets: Record<string, string>,
    type: string
  ): Record<string, any> {
    const vars: Record<string, any> = {
      // Proxmox config
      proxmox_endpoint: process.env.PROXMOX_ENDPOINT,
      proxmox_api_token: secrets.proxmox_api_token || process.env.PROXMOX_API_TOKEN,
      proxmox_node: tenant.proxmoxNode,
      proxmox_ssh_user: process.env.PROXMOX_SSH_USER || 'terraform',

      // Network config
      network_prefix: tenant.networkPrefix,
      proxy_ip: `${tenant.networkPrefix}.10`,
      web_ip: `${tenant.networkPrefix}.20`,
      db_ip: `${tenant.networkPrefix}.30`,
      gateway: `${tenant.networkPrefix}.1`,

      // VM IDs
      proxy_vm_id: tenant.vmIdOffset + 10,
      web_vm_id: tenant.vmIdOffset + 20,
      db_vm_id: tenant.vmIdOffset + 30,

      // Secrets
      oracle_sys_password: secrets.oracle_sys_password,
      apex_admin_password: secrets.apex_admin_password,
      apex_public_user_password: secrets.apex_public_user_password,
      ords_public_user_password: secrets.ords_public_user_password,
      root_password: secrets.root_password,

      // Optional secrets
      ...(secrets.cloudflare_tunnel_token && {
        cloudflare_tunnel_token: secrets.cloudflare_tunnel_token,
      }),
      ...(secrets.oracle_workspace_name && {
        oracle_workspace_name: secrets.oracle_workspace_name,
      }),
      ...(secrets.oracle_workspace_password && {
        oracle_workspace_password: secrets.oracle_workspace_password,
      }),
    };

    // Filter VMs based on type
    if (type === 'PROVISION_DB') {
      vars.create_proxy = false;
      vars.create_web = false;
      vars.create_db = true;
    } else if (type === 'PROVISION_WEB') {
      vars.create_proxy = false;
      vars.create_web = true;
      vars.create_db = false;
    } else if (type === 'PROVISION_PROXY') {
      vars.create_proxy = true;
      vars.create_web = false;
      vars.create_db = false;
    }
    // PROVISION_FULL creates all by default

    return vars;
  }

  /**
   * Update resource status based on provision type
   */
  private async updateResourcesStatus(
    tenantId: string,
    type: string,
    status: 'RUNNING' | 'ERROR' | 'STOPPED'
  ) {
    const types: string[] = [];
    if (type === 'PROVISION_FULL') {
      types.push('VM_PROXY', 'VM_WEB', 'VM_DB');
    } else if (type === 'PROVISION_PROXY') {
      types.push('VM_PROXY');
    } else if (type === 'PROVISION_WEB') {
      types.push('VM_WEB');
    } else if (type === 'PROVISION_DB') {
      types.push('VM_DB');
    }

    if (types.length > 0) {
      await prisma.resource.updateMany({
        where: {
          tenantId,
          type: { in: types as any },
        },
        data: { status },
      });
    }
  }

  /**
   * Cancel running provisioning
   */
  cancel(): void {
    this.runner.cancel();
  }
}

// Singleton instance
let provisionerInstance: TenantProvisioner | null = null;

export function getProvisioner(): TenantProvisioner {
  if (!provisionerInstance) {
    provisionerInstance = new TenantProvisioner();
  }
  return provisionerInstance;
}
