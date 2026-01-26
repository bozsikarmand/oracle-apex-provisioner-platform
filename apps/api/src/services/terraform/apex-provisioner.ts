import { TerraformRunner, LogEntry } from './runner.js';
import { getSecretProvider, InfisicalProvider } from '../secrets/index.js';
import { getProxmoxService } from '../proxmox.js';
import { prisma } from '../../index.js';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs/promises';

export type ApexLogCallback = (
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR',
  message: string
) => Promise<void>;

export interface ApexProvisioningConfig {
  tenantId: string;
  jobId: string;
  deploymentId: string;
  deployType: 'FULL' | 'DB' | 'WEB' | 'CONFIGURE';
  onLog?: ApexLogCallback;
}

export interface ApexProvisioningResult {
  success: boolean;
  outputs?: Record<string, any>;
  error?: string;
}

/**
 * APEX-specific provisioner that uses the oracle-apex-prod repository
 * for deploying Oracle APEX production environments
 */
export class ApexProvisioner {
  private runner: TerraformRunner;
  private oracleApexProdPath: string;

  constructor() {
    // Path to the oracle-apex-prod repository - REQUIRED
    const oracleApexProdPath = process.env.ORACLE_APEX_PROD_PATH;

    if (!oracleApexProdPath) {
      throw new Error(
        'ORACLE_APEX_PROD_PATH environment variable is required. ' +
        'Set it to the path of your oracle-apex-prod repository.'
      );
    }

    this.oracleApexProdPath = oracleApexProdPath;

    const workDir =
      process.env.TERRAFORM_WORK_DIR || path.join(os.tmpdir(), 'apex-provisioner');

    this.runner = new TerraformRunner({
      repoPath: this.oracleApexProdPath,
      workDir,
      env: {},
    });
  }

  /**
   * Provision APEX infrastructure for a tenant
   */
  async provision(config: ApexProvisioningConfig): Promise<ApexProvisioningResult> {
    const { tenantId, jobId, deploymentId, deployType, onLog } = config;

    // Log helper
    const log: ApexLogCallback =
      onLog ||
      (async (level, message) => {
        await prisma.jobLog.create({
          data: { jobId, level, message },
        });
      });

    try {
      // Get tenant
      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
      });

      if (!tenant) {
        return { success: false, error: 'Tenant not found' };
      }

      if (!tenant.secretProjectId) {
        return { success: false, error: 'Tenant has no secret project configured' };
      }

      // Get deployment config
      const deployment = await prisma.apexDeployment.findUnique({
        where: { id: deploymentId },
        include: {
          dbConfig: true,
          webConfig: true,
          proxyConfig: true,
        },
      });

      if (!deployment) {
        return { success: false, error: 'Deployment configuration not found' };
      }

      await log('INFO', `Starting APEX ${deployType} deployment for tenant ${tenant.name}`);
      await log('INFO', `Architecture: ${deployment.architecture}, ORDS: ${deployment.ordsServerType}`);
      await log('INFO', `Oracle: ${deployment.oracleVersion} ${deployment.oracleEdition}, APEX: ${deployment.apexVersion}`);

      // Get secrets from provider
      const provider = getSecretProvider(tenant.secretProvider);
      let secretsMap: Record<string, string> = {};

      if (provider instanceof InfisicalProvider) {
        secretsMap = await provider.getSecretsMap(tenant.secretProjectId);
      } else {
        const secrets = await provider.getSecrets(tenant.secretProjectId);
        for (const s of secrets) {
          secretsMap[s.key] = s.value;
        }
      }

      await log('INFO', `Loaded ${Object.keys(secretsMap).length} secrets from ${tenant.secretProvider}`);

      // Prepare workspace - copy terraform files from oracle-apex-prod
      const workspacePath = await this.prepareApexWorkspace(tenantId, deployment.architecture);
      await log('INFO', `Workspace prepared at ${workspacePath}`);

      // Build terraform variables
      const tfvars = await this.buildApexTfvars(tenant, deployment, secretsMap, deployType, log);
      await this.writeTfvarsFile(workspacePath, tfvars);
      await log('INFO', 'Terraform variables written');

      // Setup log streaming
      this.runner.on('log', async (entry: LogEntry) => {
        await log(entry.level, entry.message);
      });

      // Initialize resources (for tracking)
      await this.initializeApexResources(tenantId, deployment, jobId, deployType);
      await log('INFO', 'Resource tracking initialized');

      // Run terraform init
      await log('INFO', 'Running terraform init...');
      const initResult = await this.runner.init(workspacePath);
      if (!initResult.success) {
        await this.updateDeploymentStatus(deploymentId, 'ERROR');
        return { success: false, error: `Init failed: ${initResult.error}` };
      }

      // Run terraform plan
      await log('INFO', 'Running terraform plan...');
      const planResult = await this.runner.plan(workspacePath);
      if (!planResult.success) {
        await this.updateDeploymentStatus(deploymentId, 'ERROR');
        return { success: false, error: `Plan failed: ${planResult.error}` };
      }

      // Run terraform apply
      await log('INFO', 'Running terraform apply...');
      const applyResult = await this.runner.apply(workspacePath);
      if (!applyResult.success) {
        await this.updateDeploymentStatus(deploymentId, 'ERROR');
        await this.updateApexResourcesStatus(tenantId, deployType, 'ERROR');
        return { success: false, error: `Apply failed: ${applyResult.error}` };
      }

      // Get outputs
      const outputs = await this.runner.getOutput(workspacePath);
      await log('INFO', 'Terraform outputs retrieved');

      // Update resource status
      await this.updateApexResourcesStatus(tenantId, deployType, 'RUNNING');

      // Update deployment status
      await this.updateDeploymentStatus(deploymentId, 'RUNNING');

      await log('INFO', 'APEX infrastructure provisioned successfully');

      // Log connection info if available
      if (outputs.connection_info) {
        await log('INFO', `APEX URL: ${outputs.connection_info.apex_url || 'N/A'}`);
        await log('INFO', `ORDS URL: ${outputs.connection_info.ords_url || 'N/A'}`);
      }

      return { success: true, outputs };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      await log('ERROR', `APEX provisioning failed: ${message}`);

      try {
        await this.updateDeploymentStatus(deploymentId, 'ERROR');
      } catch {
        // Ignore error updating status
      }

      return { success: false, error: message };
    }
  }

  /**
   * Prepare workspace by copying terraform files from oracle-apex-prod
   */
  private async prepareApexWorkspace(
    tenantId: string,
    architecture: string
  ): Promise<string> {
    const workDir =
      process.env.TERRAFORM_WORK_DIR || path.join(os.tmpdir(), 'apex-provisioner');
    const workspacePath = path.join(workDir, `apex-${tenantId}`);

    // Create workspace directory
    await fs.mkdir(workspacePath, { recursive: true });

    // Source directory in oracle-apex-prod
    const sourceDir = path.join(
      this.oracleApexProdPath,
      'infrastructure/terraform/environments/prod'
    );

    // Copy terraform files
    const files = await fs.readdir(sourceDir);
    for (const file of files) {
      if (file.endsWith('.tf') || file.endsWith('.tf.json')) {
        const sourcePath = path.join(sourceDir, file);
        const destPath = path.join(workspacePath, file);
        await fs.copyFile(sourcePath, destPath);
      }
    }

    // Also copy modules directory if it exists in the environment
    const modulesSource = path.join(this.oracleApexProdPath, 'infrastructure/terraform/modules');
    const modulesDest = path.join(workspacePath, 'modules');

    try {
      await fs.mkdir(modulesDest, { recursive: true });
      await this.copyDirectory(modulesSource, modulesDest);
    } catch {
      // Modules might be referenced via registry or relative paths
    }

    return workspacePath;
  }

  /**
   * Recursively copy a directory
   */
  private async copyDirectory(source: string, dest: string): Promise<void> {
    const entries = await fs.readdir(source, { withFileTypes: true });

    for (const entry of entries) {
      const sourcePath = path.join(source, entry.name);
      const destPath = path.join(dest, entry.name);

      if (entry.isDirectory()) {
        await fs.mkdir(destPath, { recursive: true });
        await this.copyDirectory(sourcePath, destPath);
      } else {
        await fs.copyFile(sourcePath, destPath);
      }
    }
  }

  /**
   * Write terraform.tfvars file
   */
  private async writeTfvarsFile(
    workspacePath: string,
    vars: Record<string, any>
  ): Promise<void> {
    const lines: string[] = [];

    for (const [key, value] of Object.entries(vars)) {
      if (value === null || value === undefined) {
        continue;
      }

      if (typeof value === 'string') {
        // Escape special characters in strings
        const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        lines.push(`${key} = "${escaped}"`);
      } else if (typeof value === 'boolean') {
        lines.push(`${key} = ${value}`);
      } else if (typeof value === 'number') {
        lines.push(`${key} = ${value}`);
      } else if (Array.isArray(value)) {
        const items = value.map((v) => `"${v}"`).join(', ');
        lines.push(`${key} = [${items}]`);
      } else if (typeof value === 'object') {
        lines.push(`${key} = ${JSON.stringify(value)}`);
      }
    }

    const content = lines.join('\n') + '\n';
    await fs.writeFile(path.join(workspacePath, 'terraform.tfvars'), content);
  }

  /**
   * Build terraform variables for APEX deployment
   */
  private async buildApexTfvars(
    tenant: {
      id: string;
      name: string;
      proxmoxNode: string;
      networkPrefix: string;
      vmIdOffset: number;
      secretProjectId: string | null;
    },
    deployment: any,
    secrets: Record<string, string>,
    deployType: string,
    log: ApexLogCallback
  ): Promise<Record<string, any>> {
    // Extract subnet base from privateNetworkSubnet (e.g., "192.168.100.0/24" -> "192.168.100")
    const subnetBase = deployment.privateNetworkSubnet.split('.').slice(0, 3).join('.');

    // Check architecture type
    const isSingleVM = deployment.architecture === 'SINGLE_VM';
    const isStandaloneOrds = deployment.ordsServerType === 'STANDALONE';

    if (isSingleVM) {
      await log('INFO', 'Using Single-VM (all-in-one) architecture');
    }
    if (isStandaloneOrds) {
      await log('INFO', 'Using Standalone ORDS server');
    }

    const vars: Record<string, any> = {
      // Proxmox configuration
      proxmox_endpoint: process.env.PROXMOX_ENDPOINT,
      proxmox_api_token:
        secrets['proxmox-api-token'] ||
        secrets['proxmox_api_token'] ||
        process.env.PROXMOX_API_TOKEN,
      proxmox_node: tenant.proxmoxNode,
      proxmox_ssh_user: process.env.PROXMOX_SSH_USER || 'terraform',

      // VM naming
      vm_name_prefix: deployment.vmNamePrefix,

      // Network configuration
      private_network_bridge: deployment.privateNetworkBridge,
      private_network_subnet: deployment.privateNetworkSubnet,

      // Architecture
      architecture: isSingleVM ? 'single-vm' : 'multi-vm',
      single_vm_mode: isSingleVM,

      // Oracle configuration
      oracle_version: this.mapOracleVersion(deployment.oracleVersion),
      oracle_edition: deployment.oracleEdition,

      // APEX/ORDS versions
      apex_version: deployment.apexVersion,
      ords_version: deployment.ordsVersion,

      // ORDS server type
      ords_standalone: isStandaloneOrds,
      tomcat_version: isStandaloneOrds ? null : deployment.tomcatVersion,

      // Passwords (try both dash and underscore formats)
      oracle_sys_password:
        secrets['oracle-sys-password'] || secrets['oracle_sys_password'],
      apex_admin_password:
        secrets['apex-admin-password'] || secrets['apex_admin_password'],
      apex_public_user_password:
        secrets['apex-public-user-password'] || secrets['apex_public_user_password'],
      ords_public_user_password:
        secrets['ords-public-user-password'] || secrets['ords_public_user_password'],

      // Domain configuration
      domain: deployment.domain || '',

      // Cloudflare
      cloudflare_tunnel_token:
        secrets['cloudflare-tunnel-token'] || secrets['cloudflare_tunnel_token'] || '',

      // Feature flags
      enable_landing_page: deployment.enableLandingPage,
      warp_access_enabled: deployment.warpAccessEnabled,
    };

    // Single-VM mode: all components on one VM
    if (isSingleVM) {
      // Calculate combined resources for all-in-one VM
      const dbCores = deployment.dbConfig?.vmCores || 4;
      const dbMemory = deployment.dbConfig?.vmMemoryMb || 16384;
      const webCores = deployment.webConfig?.vmCores || 2;
      const webMemory = deployment.webConfig?.vmMemoryMb || 4096;

      // All-in-one VM with combined specs (use db specs as base, add some overhead)
      vars.single_vm_cpu_cores = Math.max(dbCores, webCores + 2);
      vars.single_vm_memory_mb = dbMemory + webMemory;
      vars.single_vm_disk_size = `${(deployment.dbConfig?.vmDiskGb || 50) + 20}G`;
      vars.single_vm_data_disk_size = `${deployment.dbConfig?.vmDataDiskGb || 100}G`;
      vars.single_vm_ip = deployment.dbConfig?.ipAddress || `${subnetBase}.50`;
      vars.single_vm_id = tenant.vmIdOffset + 50;

      // Disable separate VMs
      vars.create_proxy = false;
      vars.create_web = false;
      vars.create_db = false;
      vars.create_single_vm = true;

      await log('INFO', `Single-VM specs: ${vars.single_vm_cpu_cores} cores, ${vars.single_vm_memory_mb}MB RAM`);

      return vars;
    }

    // Database configuration
    if (deployment.dbConfig) {
      if (deployment.dbSource === 'NEW') {
        vars.db_cpu_cores = deployment.dbConfig.vmCores;
        vars.db_memory_mb = deployment.dbConfig.vmMemoryMb;
        vars.db_disk_size = `${deployment.dbConfig.vmDiskGb}G`;
        vars.db_data_disk_size = `${deployment.dbConfig.vmDataDiskGb}G`;

        // Calculate IP from subnet
        vars.db_ip = deployment.dbConfig.ipAddress || `${subnetBase}.30`;
        vars.db_vm_id = tenant.vmIdOffset + 30;
      } else if (deployment.dbSource === 'EXISTING_VM') {
        // Using existing Proxmox VM - get details from Proxmox
        const vmId = deployment.dbConfig.existingVmId;
        if (vmId) {
          await log('INFO', `Using existing VM ${vmId} for database`);
          const vmDetails = await this.getVMDetails(vmId, log);
          if (vmDetails) {
            vars.use_existing_vm_db = true;
            vars.existing_vm_db_id = vmId;
            vars.db_ip = vmDetails.ipAddress || deployment.dbConfig.ipAddress || `${subnetBase}.30`;
            vars.db_vm_id = vmId;
            vars.configure_db_only = true; // Only configure, don't create VM
            await log('INFO', `DB VM IP: ${vars.db_ip}`);
          }
        }
      } else {
        // Using existing external database
        vars.use_existing_db = true;
        vars.existing_db_host = deployment.dbConfig.hostname;
        vars.existing_db_port = deployment.dbConfig.port;
        vars.existing_db_service = deployment.dbConfig.serviceName;
      }
    }

    // Web configuration
    if (deployment.webConfig) {
      if (deployment.webSource === 'NEW') {
        vars.web_cpu_cores = deployment.webConfig.vmCores;
        vars.web_memory_mb = deployment.webConfig.vmMemoryMb;
        vars.web_disk_size = `${deployment.webConfig.vmDiskGb}G`;
        vars.web_ip = deployment.webConfig.ipAddress || `${subnetBase}.20`;
        vars.web_vm_id = tenant.vmIdOffset + 20;
      } else if (deployment.webSource === 'EXISTING_VM') {
        // Using existing Proxmox VM
        const vmId = deployment.webConfig.existingVmId;
        if (vmId) {
          await log('INFO', `Using existing VM ${vmId} for web/ORDS`);
          const vmDetails = await this.getVMDetails(vmId, log);
          if (vmDetails) {
            vars.use_existing_vm_web = true;
            vars.existing_vm_web_id = vmId;
            vars.web_ip = vmDetails.ipAddress || deployment.webConfig.ipAddress || `${subnetBase}.20`;
            vars.web_vm_id = vmId;
            vars.configure_web_only = true; // Only configure, don't create VM
            await log('INFO', `Web VM IP: ${vars.web_ip}`);
          }
        }
      } else {
        vars.use_existing_ords = true;
        vars.existing_ords_endpoint = deployment.webConfig.ordsEndpoint;
      }
    }

    // Proxy configuration
    if (deployment.proxyConfig) {
      if (deployment.proxySource === 'NEW' && !deployment.proxyConfig.useSharedProxy) {
        vars.proxy_cpu_cores = deployment.proxyConfig.vmCores;
        vars.proxy_memory_mb = deployment.proxyConfig.vmMemoryMb;
        vars.proxy_disk_size = `${deployment.proxyConfig.vmDiskGb}G`;
        vars.proxy_ip = deployment.proxyConfig.ipAddress || `${subnetBase}.10`;
        vars.proxy_vm_id = tenant.vmIdOffset + 10;
      } else if (deployment.proxySource === 'EXISTING_VM') {
        // Using existing Proxmox VM
        const vmId = deployment.proxyConfig.existingVmId;
        if (vmId) {
          await log('INFO', `Using existing VM ${vmId} for proxy`);
          const vmDetails = await this.getVMDetails(vmId, log);
          if (vmDetails) {
            vars.use_existing_vm_proxy = true;
            vars.existing_vm_proxy_id = vmId;
            vars.proxy_ip = vmDetails.ipAddress || deployment.proxyConfig.ipAddress || `${subnetBase}.10`;
            vars.proxy_vm_id = vmId;
            vars.configure_proxy_only = true; // Only configure, don't create VM
            await log('INFO', `Proxy VM IP: ${vars.proxy_ip}`);
          }
        }
      } else if (deployment.proxyConfig.useSharedProxy) {
        vars.use_shared_proxy = true;
        vars.shared_proxy_ip = deployment.proxyConfig.sharedProxyIp;
      }
    }

    // Workspace configuration
    if (deployment.workspaceName) {
      vars.oracle_workspace_name = deployment.workspaceName;
      vars.oracle_workspace_password =
        secrets['oracle-workspace-password'] || secrets['oracle_workspace_password'];
      vars.oracle_dev_password =
        secrets['oracle-dev-password'] || secrets['oracle_dev_password'];
    }

    // Custom schemas
    if (deployment.enableLibSchema) {
      vars.oracle_lib_password =
        secrets['oracle-lib-password'] || secrets['oracle_lib_password'];
      vars.oracle_lib_log_password =
        secrets['oracle-lib-log-password'] || secrets['oracle_lib_log_password'];
    }

    if (deployment.enablePortfolioApi) {
      vars.portfolio_schema_password =
        secrets['portfolio-schema-password'] || secrets['portfolio_schema_password'];
    }

    // SSH configuration
    vars.ssh_user = 'deploy';
    vars.ssh_public_key_path = process.env.SSH_PUBLIC_KEY_PATH || '~/.ssh/id_rsa.pub';
    vars.ssh_private_key_path = process.env.SSH_PRIVATE_KEY_PATH || '~/.ssh/id_rsa';

    // Infisical configuration (for terraform to use)
    if (process.env.INFISICAL_CLIENT_ID) {
      vars.infisical_client_id = process.env.INFISICAL_CLIENT_ID;
      vars.infisical_client_secret = process.env.INFISICAL_CLIENT_SECRET;
      vars.infisical_project_id = tenant.secretProjectId;
    }

    // Filter based on deploy type
    if (deployType === 'DB') {
      vars.create_proxy = false;
      vars.create_web = false;
      vars.create_db = true;
    } else if (deployType === 'WEB') {
      vars.create_proxy = false;
      vars.create_web = true;
      vars.create_db = false;
    } else if (deployType === 'CONFIGURE') {
      // Configure only - don't create new VMs
      vars.create_proxy = false;
      vars.create_web = false;
      vars.create_db = false;
    }
    // FULL creates all by default

    return vars;
  }

  /**
   * Get VM details from Proxmox
   */
  private async getVMDetails(
    vmId: number,
    log: ApexLogCallback
  ): Promise<{ ipAddress: string | null; node: string } | null> {
    try {
      const proxmoxService = getProxmoxService();
      const vmDetails = await proxmoxService.getVMDetails(vmId);

      if (!vmDetails) {
        await log('WARN', `Could not find VM ${vmId} in Proxmox`);
        return null;
      }

      // Extract IP from network interfaces
      let ipAddress: string | null = null;

      if (vmDetails.config?.networks) {
        // Try to find the first non-loopback IP
        for (const network of vmDetails.config.networks) {
          if (network.ip && !network.ip.startsWith('127.')) {
            ipAddress = network.ip.split('/')[0]; // Remove CIDR if present
            break;
          }
        }
      }

      // If no IP from config, try Cloud-Init configuration
      if (!ipAddress) {
        try {
          const cloudInitIP = await proxmoxService.getCloudInitIP(vmId);
          if (cloudInitIP) {
            ipAddress = cloudInitIP;
            await log('INFO', `Got IP from Cloud-Init config: ${ipAddress}`);
          }
        } catch {
          // Cloud-Init might not be configured
        }
      }

      // If still no IP, try to get from QEMU guest agent
      if (!ipAddress && vmDetails.status === 'running') {
        try {
          const agentInfo = await proxmoxService.getVMAgentInfo(vmId);
          if (agentInfo?.ip) {
            ipAddress = agentInfo.ip;
            await log('INFO', `Got IP from QEMU guest agent: ${ipAddress}`);
          }
        } catch {
          // Agent might not be available
        }
      }

      return {
        ipAddress,
        node: vmDetails.node,
      };
    } catch (error) {
      await log('ERROR', `Failed to get VM details for ${vmId}: ${error}`);
      return null;
    }
  }

  /**
   * Map Oracle version enum to terraform variable value
   */
  private mapOracleVersion(version: string): string {
    const mapping: Record<string, string> = {
      ORACLE_26AI: '26ai',
      ORACLE_23AI: '23ai',
      ORACLE_21C: '21c',
      ORACLE_19C: '19c',
    };
    return mapping[version] || '26ai';
  }

  /**
   * Initialize resource tracking for APEX deployment
   */
  private async initializeApexResources(
    tenantId: string,
    deployment: any,
    jobId: string,
    deployType: string
  ): Promise<void> {
    const subnetBase = deployment.privateNetworkSubnet.split('.').slice(0, 3).join('.');
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

    if (!tenant) return;

    const isSingleVM = deployment.architecture === 'SINGLE_VM';

    // Create/update resources based on deploy type
    const resourcesToCreate: Array<{
      type: 'VM_DB' | 'VM_WEB' | 'VM_PROXY';
      name: string;
      vmId: number;
      ip: string;
    }> = [];

    // Single-VM mode: create one resource representing the all-in-one VM
    if (isSingleVM && deployType === 'FULL') {
      resourcesToCreate.push({
        type: 'VM_DB', // Use VM_DB type for all-in-one (contains everything)
        name: `${deployment.vmNamePrefix}-aio`,
        vmId: tenant.vmIdOffset + 50,
        ip: deployment.dbConfig?.ipAddress || `${subnetBase}.50`,
      });
    } else {
      // Multi-VM mode: create separate resources
      if (deployType === 'FULL' || deployType === 'DB') {
        if (deployment.dbSource === 'NEW') {
          resourcesToCreate.push({
            type: 'VM_DB',
            name: `${deployment.vmNamePrefix}-db`,
            vmId: tenant.vmIdOffset + 30,
            ip: deployment.dbConfig?.ipAddress || `${subnetBase}.30`,
          });
        } else if (deployment.dbSource === 'EXISTING_VM' && deployment.dbConfig?.existingVmId) {
          // Using existing VM - track it with the existing VM ID
          resourcesToCreate.push({
            type: 'VM_DB',
            name: `${deployment.vmNamePrefix}-db (existing)`,
            vmId: deployment.dbConfig.existingVmId,
            ip: deployment.dbConfig?.ipAddress || `${subnetBase}.30`,
          });
        }
      }

      if (deployType === 'FULL' || deployType === 'WEB') {
        if (deployment.webSource === 'NEW') {
          resourcesToCreate.push({
            type: 'VM_WEB',
            name: `${deployment.vmNamePrefix}-web`,
            vmId: tenant.vmIdOffset + 20,
            ip: deployment.webConfig?.ipAddress || `${subnetBase}.20`,
          });
        } else if (deployment.webSource === 'EXISTING_VM' && deployment.webConfig?.existingVmId) {
          // Using existing VM
          resourcesToCreate.push({
            type: 'VM_WEB',
            name: `${deployment.vmNamePrefix}-web (existing)`,
            vmId: deployment.webConfig.existingVmId,
            ip: deployment.webConfig?.ipAddress || `${subnetBase}.20`,
          });
        }
      }

      if (deployType === 'FULL') {
        if (deployment.proxySource === 'NEW' && !deployment.proxyConfig?.useSharedProxy) {
          resourcesToCreate.push({
            type: 'VM_PROXY',
            name: `${deployment.vmNamePrefix}-proxy`,
            vmId: tenant.vmIdOffset + 10,
            ip: deployment.proxyConfig?.ipAddress || `${subnetBase}.10`,
          });
        } else if (deployment.proxySource === 'EXISTING_VM' && deployment.proxyConfig?.existingVmId) {
          // Using existing VM
          resourcesToCreate.push({
            type: 'VM_PROXY',
            name: `${deployment.vmNamePrefix}-proxy (existing)`,
            vmId: deployment.proxyConfig.existingVmId,
            ip: deployment.proxyConfig?.ipAddress || `${subnetBase}.10`,
          });
        }
      }
    }

    // Upsert resources
    for (const resource of resourcesToCreate) {
      await prisma.resource.upsert({
        where: {
          tenantId_type: {
            tenantId,
            type: resource.type,
          },
        },
        create: {
          tenantId,
          type: resource.type,
          name: resource.name,
          vmId: resource.vmId,
          ipAddress: resource.ip,
          proxmoxNode: tenant.proxmoxNode,
          proxmoxVmName: resource.name,
          status: 'CREATING',
          jobId,
          metadata: {
            oracleVersion: deployment.oracleVersion,
            apexVersion: deployment.apexVersion,
            architecture: deployment.architecture,
          },
        },
        update: {
          name: resource.name,
          vmId: resource.vmId,
          ipAddress: resource.ip,
          status: 'CREATING',
          jobId,
        },
      });
    }
  }

  /**
   * Update APEX resource status
   */
  private async updateApexResourcesStatus(
    tenantId: string,
    deployType: string,
    status: 'RUNNING' | 'ERROR' | 'STOPPED'
  ): Promise<void> {
    const types: string[] = [];

    if (deployType === 'FULL') {
      types.push('VM_PROXY', 'VM_WEB', 'VM_DB');
    } else if (deployType === 'DB') {
      types.push('VM_DB');
    } else if (deployType === 'WEB') {
      types.push('VM_WEB');
    }

    if (types.length > 0) {
      await prisma.resource.updateMany({
        where: {
          tenantId,
          type: { in: types as any },
          status: 'CREATING',
        },
        data: { status },
      });
    }
  }

  /**
   * Update deployment status
   */
  private async updateDeploymentStatus(
    deploymentId: string,
    status: 'PENDING' | 'CONFIGURING' | 'DEPLOYING' | 'RUNNING' | 'ERROR' | 'DESTROYED'
  ): Promise<void> {
    await prisma.apexDeployment.update({
      where: { id: deploymentId },
      data: { status },
    });
  }

  /**
   * Cancel running provisioning
   */
  cancel(): void {
    this.runner.cancel();
  }
}

// Singleton instance
let apexProvisionerInstance: ApexProvisioner | null = null;

export function getApexProvisioner(): ApexProvisioner {
  if (!apexProvisionerInstance) {
    apexProvisionerInstance = new ApexProvisioner();
  }
  return apexProvisionerInstance;
}
