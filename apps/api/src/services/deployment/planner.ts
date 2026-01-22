import { getProxmoxService, ProxmoxVM, ProxmoxVMDetails } from '../proxmox.js';

// Types
export type VMRole = 'web' | 'db' | 'proxy' | 'all-in-one';
export type Architecture = 'all-in-one' | 'separate';

export interface VMSpecs {
  cpus: number;
  memory: number; // MB
  disk: number; // GB
}

export interface VMAnalysis {
  vmid: number;
  name: string;
  node: string;
  status: string;
  type: 'qemu' | 'lxc';
  specs: VMSpecs;
  suggestedRole: VMRole | null;
  canBeConfigured: boolean;
  suitability: {
    web: { suitable: boolean; reason: string };
    db: { suitable: boolean; reason: string };
    proxy: { suitable: boolean; reason: string };
    'all-in-one': { suitable: boolean; reason: string };
  };
  issues: string[];
}

export interface ExistingVMSuggestion {
  vmid: number;
  name: string;
  node: string;
  role: VMRole;
  canBeConfigured: boolean;
  reason?: string;
  configurationNeeded: string[];
}

export interface NewVMSpec {
  role: VMRole;
  specs: VMSpecs;
  name: string;
}

export interface DeploymentPlan {
  architecture: Architecture;
  existingVMs: ExistingVMSuggestion[];
  newVMs: NewVMSpec[];
  configurationNeeded: {
    vmid: number;
    actions: string[];
  }[];
  summary: {
    totalVMsNeeded: number;
    existingVMsUsed: number;
    newVMsToCreate: number;
    estimatedResources: VMSpecs;
  };
}

export interface DeploymentRequirements {
  architecture: Architecture;
  tenantName: string;
  selectedVMs?: {
    vmid: number;
    role: VMRole;
  }[];
}

// Minimum specs for each role
const MIN_SPECS: Record<VMRole, VMSpecs> = {
  web: { cpus: 2, memory: 4096, disk: 40 },
  db: { cpus: 2, memory: 4096, disk: 100 },
  proxy: { cpus: 1, memory: 1024, disk: 20 },
  'all-in-one': { cpus: 4, memory: 8192, disk: 150 },
};

// Recommended specs for each role
const RECOMMENDED_SPECS: Record<VMRole, VMSpecs> = {
  web: { cpus: 4, memory: 8192, disk: 60 },
  db: { cpus: 4, memory: 16384, disk: 200 },
  proxy: { cpus: 2, memory: 2048, disk: 30 },
  'all-in-one': { cpus: 8, memory: 32768, disk: 300 },
};

/**
 * Service for planning deployments with existing VM consideration
 */
export class DeploymentPlanner {
  private proxmoxService = getProxmoxService();

  /**
   * Get all VMs and analyze them for deployment suitability
   */
  async analyzeExistingVMs(): Promise<VMAnalysis[]> {
    const vms = await this.proxmoxService.listVMs();

    // Filter out templates and get details for each VM
    const analyses: VMAnalysis[] = [];

    for (const vm of vms) {
      if (vm.template) continue;

      try {
        const details = await this.proxmoxService.getVMDetails(vm.vmid, vm.node);
        const analysis = this.analyzeVM(details);
        analyses.push(analysis);
      } catch (error) {
        // Skip VMs we can't get details for
        console.warn(`Could not analyze VM ${vm.vmid}:`, error);
      }
    }

    return analyses;
  }

  /**
   * Analyze a single VM for deployment suitability
   */
  analyzeVM(vm: ProxmoxVMDetails): VMAnalysis {
    const specs: VMSpecs = {
      cpus: vm.config.cores * vm.config.sockets,
      memory: vm.config.memory,
      disk: this.calculateTotalDisk(vm.config.disks),
    };

    const issues: string[] = [];

    // Check if VM is running
    if (vm.status === 'running') {
      issues.push('VM is currently running - may need to be stopped for configuration');
    }

    // Check if LXC (limited for some workloads)
    if (vm.type === 'lxc') {
      issues.push('LXC container - may have limitations for Oracle DB');
    }

    // Analyze suitability for each role
    const suitability = {
      web: this.checkSuitability(specs, 'web', vm.type),
      db: this.checkSuitability(specs, 'db', vm.type),
      proxy: this.checkSuitability(specs, 'proxy', vm.type),
      'all-in-one': this.checkSuitability(specs, 'all-in-one', vm.type),
    };

    // Suggest best role
    let suggestedRole: VMRole | null = null;
    if (suitability['all-in-one'].suitable) {
      suggestedRole = 'all-in-one';
    } else if (suitability.db.suitable) {
      suggestedRole = 'db';
    } else if (suitability.web.suitable) {
      suggestedRole = 'web';
    } else if (suitability.proxy.suitable) {
      suggestedRole = 'proxy';
    }

    const canBeConfigured =
      suitability.web.suitable ||
      suitability.db.suitable ||
      suitability.proxy.suitable ||
      suitability['all-in-one'].suitable;

    return {
      vmid: vm.vmid,
      name: vm.name,
      node: vm.node,
      status: vm.status,
      type: vm.type,
      specs,
      suggestedRole,
      canBeConfigured,
      suitability,
      issues,
    };
  }

  /**
   * Check if VM specs meet requirements for a role
   */
  private checkSuitability(
    specs: VMSpecs,
    role: VMRole,
    vmType: 'qemu' | 'lxc'
  ): { suitable: boolean; reason: string } {
    const minSpecs = MIN_SPECS[role];

    // LXC not suitable for DB role (Oracle needs QEMU)
    if (vmType === 'lxc' && role === 'db') {
      return { suitable: false, reason: 'LXC containers not supported for Oracle DB' };
    }

    if (specs.cpus < minSpecs.cpus) {
      return {
        suitable: false,
        reason: `Insufficient CPU: ${specs.cpus} cores (need ${minSpecs.cpus})`,
      };
    }

    if (specs.memory < minSpecs.memory) {
      return {
        suitable: false,
        reason: `Insufficient memory: ${specs.memory}MB (need ${minSpecs.memory}MB)`,
      };
    }

    if (specs.disk < minSpecs.disk) {
      return {
        suitable: false,
        reason: `Insufficient disk: ${specs.disk}GB (need ${minSpecs.disk}GB)`,
      };
    }

    // Check if meets recommended specs
    const recSpecs = RECOMMENDED_SPECS[role];
    if (specs.cpus >= recSpecs.cpus && specs.memory >= recSpecs.memory && specs.disk >= recSpecs.disk) {
      return { suitable: true, reason: 'Meets recommended specifications' };
    }

    return { suitable: true, reason: 'Meets minimum specifications' };
  }

  /**
   * Calculate total disk size from disk configurations
   */
  private calculateTotalDisk(disks: { size: number }[]): number {
    const totalBytes = disks.reduce((sum, disk) => sum + disk.size, 0);
    return Math.round(totalBytes / (1024 * 1024 * 1024)); // Convert to GB
  }

  /**
   * Create a deployment plan based on requirements
   */
  async createPlan(requirements: DeploymentRequirements): Promise<DeploymentPlan> {
    const analyses = await this.analyzeExistingVMs();

    const existingVMs: ExistingVMSuggestion[] = [];
    const newVMs: NewVMSpec[] = [];
    const configurationNeeded: { vmid: number; actions: string[] }[] = [];

    if (requirements.architecture === 'all-in-one') {
      // Look for a VM that can handle all-in-one
      const allInOneVM = this.findBestVM(analyses, 'all-in-one', requirements.selectedVMs);

      if (allInOneVM) {
        existingVMs.push(this.createVMSuggestion(allInOneVM, 'all-in-one'));
        if (allInOneVM.status === 'running') {
          configurationNeeded.push({
            vmid: allInOneVM.vmid,
            actions: ['Stop VM', 'Apply configuration', 'Start VM'],
          });
        }
      } else {
        newVMs.push({
          role: 'all-in-one',
          specs: RECOMMENDED_SPECS['all-in-one'],
          name: `${requirements.tenantName}-apex`,
        });
      }
    } else {
      // Separate VMs architecture
      const roles: VMRole[] = ['db', 'web', 'proxy'];
      const usedVMIds = new Set<number>();

      for (const role of roles) {
        const selectedVM = requirements.selectedVMs?.find((s) => s.role === role);

        if (selectedVM) {
          // User explicitly selected a VM for this role
          const vm = analyses.find((a) => a.vmid === selectedVM.vmid);
          if (vm && vm.suitability[role].suitable) {
            existingVMs.push(this.createVMSuggestion(vm, role));
            usedVMIds.add(vm.vmid);
            if (vm.status === 'running') {
              configurationNeeded.push({
                vmid: vm.vmid,
                actions: ['Stop VM', `Install ${role} components`, 'Start VM'],
              });
            }
            continue;
          }
        }

        // Find best available VM for this role
        const availableVMs = analyses.filter((a) => !usedVMIds.has(a.vmid));
        const bestVM = this.findBestVM(availableVMs, role, undefined);

        if (bestVM) {
          existingVMs.push(this.createVMSuggestion(bestVM, role));
          usedVMIds.add(bestVM.vmid);
          if (bestVM.status === 'running') {
            configurationNeeded.push({
              vmid: bestVM.vmid,
              actions: ['Stop VM', `Install ${role} components`, 'Start VM'],
            });
          }
        } else {
          // Need to create new VM
          newVMs.push({
            role,
            specs: RECOMMENDED_SPECS[role],
            name: `${requirements.tenantName}-${role}`,
          });
        }
      }
    }

    // Calculate summary
    const totalVMsNeeded = requirements.architecture === 'all-in-one' ? 1 : 3;
    const estimatedResources = this.calculateTotalResources(existingVMs, newVMs);

    return {
      architecture: requirements.architecture,
      existingVMs,
      newVMs,
      configurationNeeded,
      summary: {
        totalVMsNeeded,
        existingVMsUsed: existingVMs.length,
        newVMsToCreate: newVMs.length,
        estimatedResources,
      },
    };
  }

  /**
   * Find the best VM for a given role
   */
  private findBestVM(
    analyses: VMAnalysis[],
    role: VMRole,
    selectedVMs?: { vmid: number; role: VMRole }[]
  ): VMAnalysis | null {
    // If user selected a VM for this role, use it
    if (selectedVMs) {
      const selected = selectedVMs.find((s) => s.role === role);
      if (selected) {
        const vm = analyses.find((a) => a.vmid === selected.vmid);
        if (vm && vm.suitability[role].suitable) {
          return vm;
        }
      }
    }

    // Find suitable VMs, prefer stopped ones
    const suitable = analyses
      .filter((a) => a.suitability[role].suitable)
      .sort((a, b) => {
        // Prefer stopped VMs
        if (a.status === 'stopped' && b.status !== 'stopped') return -1;
        if (b.status === 'stopped' && a.status !== 'stopped') return 1;

        // Prefer QEMU over LXC for DB
        if (role === 'db') {
          if (a.type === 'qemu' && b.type === 'lxc') return -1;
          if (b.type === 'qemu' && a.type === 'lxc') return 1;
        }

        // Prefer VMs with more resources
        const aScore = a.specs.cpus * 1000 + a.specs.memory;
        const bScore = b.specs.cpus * 1000 + b.specs.memory;
        return bScore - aScore;
      });

    return suitable[0] || null;
  }

  /**
   * Create a VM suggestion from analysis
   */
  private createVMSuggestion(analysis: VMAnalysis, role: VMRole): ExistingVMSuggestion {
    const configurationNeeded: string[] = [];

    if (analysis.status === 'running') {
      configurationNeeded.push('Stop VM before configuration');
    }

    configurationNeeded.push(`Install ${role} software stack`);
    configurationNeeded.push('Configure networking');
    configurationNeeded.push('Apply security settings');

    return {
      vmid: analysis.vmid,
      name: analysis.name,
      node: analysis.node,
      role,
      canBeConfigured: true,
      reason: analysis.suitability[role].reason,
      configurationNeeded,
    };
  }

  /**
   * Calculate total resources needed
   */
  private calculateTotalResources(
    existingVMs: ExistingVMSuggestion[],
    newVMs: NewVMSpec[]
  ): VMSpecs {
    let cpus = 0;
    let memory = 0;
    let disk = 0;

    // New VMs count towards resource estimate
    for (const vm of newVMs) {
      cpus += vm.specs.cpus;
      memory += vm.specs.memory;
      disk += vm.specs.disk;
    }

    return { cpus, memory, disk };
  }

  /**
   * Get minimum and recommended specs for a role
   */
  getSpecsForRole(role: VMRole): { minimum: VMSpecs; recommended: VMSpecs } {
    return {
      minimum: MIN_SPECS[role],
      recommended: RECOMMENDED_SPECS[role],
    };
  }
}

// Singleton instance
let deploymentPlanner: DeploymentPlanner | null = null;

export function getDeploymentPlanner(): DeploymentPlanner {
  if (!deploymentPlanner) {
    deploymentPlanner = new DeploymentPlanner();
  }
  return deploymentPlanner;
}
