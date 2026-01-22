import { getConfigService } from './config.js';

// Types
export interface ProxmoxVM {
  vmid: number;
  name: string;
  node: string;
  type: 'qemu' | 'lxc';
  status: 'running' | 'stopped' | 'paused' | 'unknown';
  cpu: number;
  cpus: number;
  mem: number;
  maxmem: number;
  disk: number;
  maxdisk: number;
  uptime: number;
  netin: number;
  netout: number;
  template: boolean;
  tags?: string[];
}

export interface NetworkConfig {
  id: string;
  bridge?: string;
  model?: string;
  macaddr?: string;
  firewall?: boolean;
  tag?: number;
  ip?: string; // IP address if configured
}

export interface DiskConfig {
  id: string;
  storage: string;
  size: number;
  format?: string;
}

export interface ProxmoxVMDetails extends ProxmoxVM {
  config: {
    cores: number;
    sockets: number;
    memory: number;
    balloon?: number;
    boot?: string;
    ostype?: string;
    agent?: boolean;
    cloudinit?: boolean;
    networks: NetworkConfig[];
    disks: DiskConfig[];
  };
}

export interface ProxmoxNode {
  node: string;
  status: 'online' | 'offline' | 'unknown';
  cpu: number;
  maxcpu: number;
  mem: number;
  maxmem: number;
  disk: number;
  maxdisk: number;
  uptime: number;
}

interface ProxmoxConfig {
  endpoint: string;
  apiToken: string;
  defaultNode?: string;
}

/**
 * Service for interacting with Proxmox VE API
 */
export class ProxmoxService {
  private cachedConfig: ProxmoxConfig | null = null;

  /**
   * Get Proxmox configuration from SystemConfig
   */
  private async getConfig(): Promise<ProxmoxConfig> {
    if (this.cachedConfig) {
      return this.cachedConfig;
    }

    const configService = getConfigService();

    const endpoint = await configService.getConfig<string>('proxmox.endpoint');
    const apiToken = await configService.getConfig<string>('proxmox.apiToken');
    const defaultNode = await configService.getConfig<string>('proxmox.defaultNode');

    if (!endpoint || !apiToken) {
      throw new Error('Proxmox not configured. Complete setup wizard first.');
    }

    this.cachedConfig = { endpoint, apiToken, defaultNode: defaultNode || undefined };
    return this.cachedConfig;
  }

  /**
   * Clear cached configuration
   */
  clearCache(): void {
    this.cachedConfig = null;
  }

  /**
   * Make authenticated request to Proxmox API
   */
  private async request<T = any>(path: string, options: RequestInit = {}): Promise<T> {
    const { endpoint, apiToken } = await this.getConfig();

    // Parse token: user@realm!tokenid=secret
    const [tokenId, tokenSecret] = apiToken.split('=');

    const response = await fetch(`${endpoint}/api2/json${path}`, {
      ...options,
      headers: {
        Authorization: `PVEAPIToken=${tokenId}=${tokenSecret}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Proxmox API error (${response.status}): ${error}`);
    }

    const data = await response.json();
    return data.data;
  }

  /**
   * List all nodes in the cluster
   */
  async listNodes(): Promise<ProxmoxNode[]> {
    const nodes = await this.request<any[]>('/nodes');

    return nodes.map((n) => ({
      node: n.node,
      status: n.status || 'unknown',
      cpu: n.cpu || 0,
      maxcpu: n.maxcpu || 0,
      mem: n.mem || 0,
      maxmem: n.maxmem || 0,
      disk: n.disk || 0,
      maxdisk: n.maxdisk || 0,
      uptime: n.uptime || 0,
    }));
  }

  /**
   * List all VMs in the cluster
   */
  async listVMs(): Promise<ProxmoxVM[]> {
    // Use cluster resources endpoint for all VMs
    const resources = await this.request<any[]>('/cluster/resources?type=vm');

    return resources
      .filter((r) => r.type === 'qemu' || r.type === 'lxc')
      .map((r) => this.mapResourceToVM(r));
  }

  /**
   * List VMs on a specific node
   */
  async listVMsOnNode(node: string): Promise<ProxmoxVM[]> {
    const [qemuVMs, lxcContainers] = await Promise.all([
      this.request<any[]>(`/nodes/${node}/qemu`).catch(() => []),
      this.request<any[]>(`/nodes/${node}/lxc`).catch(() => []),
    ]);

    const vms: ProxmoxVM[] = [
      ...qemuVMs.map((vm) => this.mapQemuToVM(vm, node)),
      ...lxcContainers.map((ct) => this.mapLxcToVM(ct, node)),
    ];

    return vms;
  }

  /**
   * Get VM details including configuration
   */
  async getVMDetails(vmid: number, node?: string): Promise<ProxmoxVMDetails> {
    // Find VM if node not provided
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) {
        throw new Error(`VM ${vmid} not found`);
      }
      node = vm.node;
    }

    // Get basic VM info and config in parallel
    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const [status, config] = await Promise.all([
      this.request<any>(`/nodes/${node}/${endpoint}/${vmid}/status/current`),
      this.request<any>(`/nodes/${node}/${endpoint}/${vmid}/config`),
    ]);

    const vm = this.mapStatusToVM(status, node, isQemu ? 'qemu' : 'lxc');

    return {
      ...vm,
      config: this.parseVMConfig(config, isQemu),
    };
  }

  /**
   * Check if a VM is QEMU (vs LXC)
   */
  private async isQemuVM(vmid: number, node: string): Promise<boolean> {
    try {
      await this.request(`/nodes/${node}/qemu/${vmid}/status/current`);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Start a VM
   */
  async startVM(vmid: number, node?: string): Promise<string> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const result = await this.request<string>(
      `/nodes/${node}/${endpoint}/${vmid}/status/start`,
      { method: 'POST' }
    );

    return result; // Returns task ID
  }

  /**
   * Stop a VM
   */
  async stopVM(vmid: number, node?: string): Promise<string> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const result = await this.request<string>(
      `/nodes/${node}/${endpoint}/${vmid}/status/stop`,
      { method: 'POST' }
    );

    return result;
  }

  /**
   * Shutdown a VM gracefully
   */
  async shutdownVM(vmid: number, node?: string): Promise<string> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const result = await this.request<string>(
      `/nodes/${node}/${endpoint}/${vmid}/status/shutdown`,
      { method: 'POST' }
    );

    return result;
  }

  /**
   * Reboot a VM
   */
  async rebootVM(vmid: number, node?: string): Promise<string> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const result = await this.request<string>(
      `/nodes/${node}/${endpoint}/${vmid}/status/reboot`,
      { method: 'POST' }
    );

    return result;
  }

  /**
   * Get VM network info from QEMU guest agent
   * Returns primary IP address if agent is available and running
   */
  async getVMAgentInfo(vmid: number, node?: string): Promise<{ ip: string | null } | null> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);

    // Only QEMU VMs have guest agent support
    if (!isQemu) {
      return null;
    }

    try {
      // Try to get network interfaces from guest agent
      const result = await this.request<any[]>(
        `/nodes/${node}/qemu/${vmid}/agent/network-get-interfaces`
      );

      if (!result || !Array.isArray(result)) {
        return null;
      }

      // Find first non-loopback IPv4 address
      for (const iface of result) {
        if (iface.name === 'lo') continue; // Skip loopback

        if (iface['ip-addresses']) {
          for (const addr of iface['ip-addresses']) {
            if (
              addr['ip-address-type'] === 'ipv4' &&
              !addr['ip-address'].startsWith('127.')
            ) {
              return { ip: addr['ip-address'] };
            }
          }
        }
      }

      return { ip: null };
    } catch (error) {
      // Guest agent might not be available/running
      return null;
    }
  }

  /**
   * Get Cloud-Init IP configuration if available
   */
  async getCloudInitIP(vmid: number, node?: string): Promise<string | null> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    try {
      const config = await this.request<any>(`/nodes/${node}/qemu/${vmid}/config`);

      // Check ipconfig0-9 for static IP
      for (let i = 0; i <= 9; i++) {
        const key = `ipconfig${i}`;
        if (config[key]) {
          // Format: ip=192.168.1.100/24,gw=192.168.1.1
          const match = config[key].match(/ip=([^\/,]+)/);
          if (match && match[1] && match[1] !== 'dhcp') {
            return match[1];
          }
        }
      }

      return null;
    } catch {
      return null;
    }
  }

  // Helper methods for mapping API responses

  private mapResourceToVM(r: any): ProxmoxVM {
    return {
      vmid: r.vmid,
      name: r.name || `VM ${r.vmid}`,
      node: r.node,
      type: r.type === 'lxc' ? 'lxc' : 'qemu',
      status: this.mapStatus(r.status),
      cpu: r.cpu || 0,
      cpus: r.maxcpu || 0,
      mem: r.mem || 0,
      maxmem: r.maxmem || 0,
      disk: r.disk || 0,
      maxdisk: r.maxdisk || 0,
      uptime: r.uptime || 0,
      netin: r.netin || 0,
      netout: r.netout || 0,
      template: r.template === 1,
      tags: r.tags ? r.tags.split(';') : undefined,
    };
  }

  private mapQemuToVM(vm: any, node: string): ProxmoxVM {
    return {
      vmid: vm.vmid,
      name: vm.name || `VM ${vm.vmid}`,
      node,
      type: 'qemu',
      status: this.mapStatus(vm.status),
      cpu: vm.cpu || 0,
      cpus: vm.cpus || vm.maxcpu || 0,
      mem: vm.mem || 0,
      maxmem: vm.maxmem || 0,
      disk: vm.disk || 0,
      maxdisk: vm.maxdisk || 0,
      uptime: vm.uptime || 0,
      netin: vm.netin || 0,
      netout: vm.netout || 0,
      template: vm.template === 1,
      tags: vm.tags ? vm.tags.split(';') : undefined,
    };
  }

  private mapLxcToVM(ct: any, node: string): ProxmoxVM {
    return {
      vmid: ct.vmid,
      name: ct.name || `CT ${ct.vmid}`,
      node,
      type: 'lxc',
      status: this.mapStatus(ct.status),
      cpu: ct.cpu || 0,
      cpus: ct.cpus || ct.maxcpu || 0,
      mem: ct.mem || 0,
      maxmem: ct.maxmem || 0,
      disk: ct.disk || 0,
      maxdisk: ct.maxdisk || 0,
      uptime: ct.uptime || 0,
      netin: ct.netin || 0,
      netout: ct.netout || 0,
      template: ct.template === 1,
      tags: ct.tags ? ct.tags.split(';') : undefined,
    };
  }

  private mapStatusToVM(status: any, node: string, type: 'qemu' | 'lxc'): ProxmoxVM {
    return {
      vmid: status.vmid,
      name: status.name || `${type === 'qemu' ? 'VM' : 'CT'} ${status.vmid}`,
      node,
      type,
      status: this.mapStatus(status.status || status.qmpstatus),
      cpu: status.cpu || 0,
      cpus: status.cpus || 0,
      mem: status.mem || 0,
      maxmem: status.maxmem || 0,
      disk: status.disk || 0,
      maxdisk: status.maxdisk || 0,
      uptime: status.uptime || 0,
      netin: status.netin || 0,
      netout: status.netout || 0,
      template: status.template === 1,
    };
  }

  private mapStatus(status: string): ProxmoxVM['status'] {
    switch (status) {
      case 'running':
        return 'running';
      case 'stopped':
        return 'stopped';
      case 'paused':
        return 'paused';
      default:
        return 'unknown';
    }
  }

  private parseVMConfig(config: any, isQemu: boolean): ProxmoxVMDetails['config'] {
    const networks: NetworkConfig[] = [];
    const disks: DiskConfig[] = [];

    // Parse network interfaces
    for (let i = 0; i < 10; i++) {
      const netKey = `net${i}`;
      if (config[netKey]) {
        const netConfig = this.parseNetworkConfig(config[netKey], netKey);
        if (netConfig) networks.push(netConfig);
      }
    }

    // Parse disks
    const diskKeys = isQemu
      ? ['scsi0', 'scsi1', 'scsi2', 'virtio0', 'virtio1', 'ide0', 'ide1', 'sata0', 'sata1']
      : ['rootfs', 'mp0', 'mp1', 'mp2'];

    for (const key of diskKeys) {
      if (config[key]) {
        const diskConfig = this.parseDiskConfig(config[key], key);
        if (diskConfig) disks.push(diskConfig);
      }
    }

    return {
      cores: config.cores || 1,
      sockets: config.sockets || 1,
      memory: config.memory || 512,
      balloon: config.balloon,
      boot: config.boot,
      ostype: config.ostype,
      agent: config.agent === 1 || config.agent === '1',
      cloudinit: !!config.cicustom || !!config.ciuser || !!config.cipassword,
      networks,
      disks,
    };
  }

  private parseNetworkConfig(netString: string, id: string): NetworkConfig | null {
    // Format: virtio=AA:BB:CC:DD:EE:FF,bridge=vmbr0,firewall=1
    const parts = netString.split(',');
    const config: NetworkConfig = { id };

    for (const part of parts) {
      const [key, value] = part.split('=');
      if (key === 'bridge') config.bridge = value;
      else if (key === 'virtio' || key === 'e1000' || key === 'rtl8139') {
        config.model = key;
        config.macaddr = value;
      } else if (key === 'firewall') config.firewall = value === '1';
      else if (key === 'tag') config.tag = parseInt(value);
    }

    return config;
  }

  private parseDiskConfig(diskString: string, id: string): DiskConfig | null {
    // Format: local-lvm:vm-100-disk-0,size=32G
    const parts = diskString.split(',');
    const [storageInfo] = parts;

    if (!storageInfo.includes(':')) return null;

    const [storage] = storageInfo.split(':');
    let size = 0;

    for (const part of parts) {
      if (part.startsWith('size=')) {
        const sizeStr = part.replace('size=', '');
        if (sizeStr.endsWith('G')) {
          size = parseInt(sizeStr) * 1024 * 1024 * 1024;
        } else if (sizeStr.endsWith('M')) {
          size = parseInt(sizeStr) * 1024 * 1024;
        } else if (sizeStr.endsWith('T')) {
          size = parseInt(sizeStr) * 1024 * 1024 * 1024 * 1024;
        } else {
          size = parseInt(sizeStr);
        }
      }
    }

    return { id, storage, size };
  }

  // ============================================
  // Snapshot Management
  // ============================================

  /**
   * Create a snapshot of a VM
   */
  async createVMSnapshot(
    vmid: number,
    snapname: string,
    description?: string,
    node?: string
  ): Promise<string> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const body: Record<string, string> = { snapname };
    if (description) {
      body.description = description;
    }

    const result = await this.request<string>(
      `/nodes/${node}/${endpoint}/${vmid}/snapshot`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );

    return result; // Returns task ID
  }

  /**
   * List snapshots of a VM
   */
  async listVMSnapshots(vmid: number, node?: string): Promise<{
    name: string;
    description?: string;
    snaptime?: number;
    parent?: string;
  }[]> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const snapshots = await this.request<any[]>(
      `/nodes/${node}/${endpoint}/${vmid}/snapshot`
    );

    return snapshots
      .filter((s) => s.name !== 'current')
      .map((s) => ({
        name: s.name,
        description: s.description,
        snaptime: s.snaptime,
        parent: s.parent,
      }));
  }

  /**
   * Restore a VM to a snapshot
   */
  async restoreVMSnapshot(vmid: number, snapname: string, node?: string): Promise<string> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const result = await this.request<string>(
      `/nodes/${node}/${endpoint}/${vmid}/snapshot/${snapname}/rollback`,
      { method: 'POST' }
    );

    return result; // Returns task ID
  }

  /**
   * Delete a VM snapshot
   */
  async deleteVMSnapshot(vmid: number, snapname: string, node?: string): Promise<string> {
    if (!node) {
      const vms = await this.listVMs();
      const vm = vms.find((v) => v.vmid === vmid);
      if (!vm) throw new Error(`VM ${vmid} not found`);
      node = vm.node;
    }

    const isQemu = await this.isQemuVM(vmid, node);
    const endpoint = isQemu ? 'qemu' : 'lxc';

    const result = await this.request<string>(
      `/nodes/${node}/${endpoint}/${vmid}/snapshot/${snapname}`,
      { method: 'DELETE' }
    );

    return result; // Returns task ID
  }

  /**
   * Wait for a task to complete
   */
  async waitForTask(node: string, taskId: string, timeoutMs = 300000): Promise<boolean> {
    const startTime = Date.now();
    const pollInterval = 2000;

    while (Date.now() - startTime < timeoutMs) {
      const status = await this.request<any>(`/nodes/${node}/tasks/${taskId}/status`);

      if (status.status === 'stopped') {
        return status.exitstatus === 'OK';
      }

      await new Promise((resolve) => setTimeout(resolve, pollInterval));
    }

    throw new Error(`Task ${taskId} timed out after ${timeoutMs}ms`);
  }
}

// Singleton instance
let proxmoxService: ProxmoxService | null = null;

export function getProxmoxService(): ProxmoxService {
  if (!proxmoxService) {
    proxmoxService = new ProxmoxService();
  }
  return proxmoxService;
}
