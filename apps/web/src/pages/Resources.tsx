import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Server,
  Database,
  Globe,
  AlertCircle,
  CheckCircle,
  Clock,
  XCircle,
  RefreshCw,
  Play,
  Square,
  RotateCcw,
  Cpu,
  HardDrive,
  MemoryStick,
  Monitor,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

interface Resource {
  id: string;
  tenantId: string;
  type: 'VM_PROXY' | 'VM_WEB' | 'VM_DB';
  name: string;
  vmId: number | null;
  ipAddress: string | null;
  proxmoxNode: string | null;
  proxmoxVmName: string | null;
  status: 'PENDING' | 'CREATING' | 'RUNNING' | 'STOPPED' | 'ERROR' | 'DESTROYING' | 'DESTROYED';
  metadata: Record<string, unknown> | null;
  jobId: string | null;
  createdAt: string;
  updatedAt: string;
  tenant?: { name: string };
}

interface ResourceStats {
  total: number;
  byStatus: Record<string, number>;
  byType: Record<string, number>;
}

interface ProxmoxVM {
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

type TabType = 'tracked' | 'proxmox';

export default function Resources() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [activeTab, setActiveTab] = useState<TabType>('tracked');

  const { data: resources, isLoading: resourcesLoading } = useQuery<Resource[]>({
    queryKey: ['resources'],
    queryFn: () => api.get('/resources'),
  });

  const { data: stats } = useQuery<ResourceStats>({
    queryKey: ['resource-stats'],
    queryFn: () => api.get('/resources/stats/summary'),
    enabled: isAdmin,
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Resources</h1>

        {/* Tabs */}
        <div className="flex bg-gray-100 rounded-lg p-1">
          <button
            onClick={() => setActiveTab('tracked')}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors ${
              activeTab === 'tracked'
                ? 'bg-white shadow text-gray-900'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Tracked Resources
          </button>
          <button
            onClick={() => setActiveTab('proxmox')}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors ${
              activeTab === 'proxmox'
                ? 'bg-white shadow text-gray-900'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Proxmox VMs
          </button>
        </div>
      </div>

      {activeTab === 'tracked' ? (
        <TrackedResourcesView
          resources={resources || []}
          stats={stats}
          isAdmin={isAdmin}
          isLoading={resourcesLoading}
        />
      ) : (
        <ProxmoxVMsView />
      )}
    </div>
  );
}

// ============================================
// Tracked Resources View
// ============================================

function TrackedResourcesView({
  resources,
  stats,
  isAdmin,
  isLoading,
}: {
  resources: Resource[];
  stats: ResourceStats | undefined;
  isAdmin: boolean;
  isLoading: boolean;
}) {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Loading resources...</div>
      </div>
    );
  }

  return (
    <>
      {isAdmin && stats && (
        <div className="grid grid-cols-4 gap-4 mb-6">
          <StatCard label="Total VMs" value={stats.total} />
          <StatCard label="Running" value={stats.byStatus?.RUNNING || 0} color="green" />
          <StatCard label="Creating" value={stats.byStatus?.CREATING || 0} color="blue" />
          <StatCard label="Errors" value={stats.byStatus?.ERROR || 0} color="red" />
        </div>
      )}

      {isAdmin ? (
        <AdminResourceView resources={resources} />
      ) : (
        <TenantResourceView resources={resources} />
      )}
    </>
  );
}

// ============================================
// Proxmox VMs View
// ============================================

function ProxmoxVMsView() {
  const queryClient = useQueryClient();

  const {
    data: vms,
    isLoading,
    error,
    refetch,
    isFetching,
  } = useQuery<ProxmoxVM[]>({
    queryKey: ['proxmox-vms'],
    queryFn: () => api.get('/proxmox/vms'),
    staleTime: 30000, // 30 seconds
  });

  const startMutation = useMutation({
    mutationFn: (vmid: number) => api.post(`/proxmox/vms/${vmid}/start`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proxmox-vms'] });
    },
  });

  const stopMutation = useMutation({
    mutationFn: (vmid: number) => api.post(`/proxmox/vms/${vmid}/shutdown`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proxmox-vms'] });
    },
  });

  const rebootMutation = useMutation({
    mutationFn: (vmid: number) => api.post(`/proxmox/vms/${vmid}/reboot`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['proxmox-vms'] });
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Loading Proxmox VMs...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-center">
        <AlertCircle className="h-8 w-8 text-red-500 mx-auto mb-2" />
        <p className="text-red-700">
          {error instanceof Error ? error.message : 'Failed to load Proxmox VMs'}
        </p>
        <p className="text-sm text-red-500 mt-1">
          Make sure Proxmox is configured in the setup wizard.
        </p>
      </div>
    );
  }

  const runningVMs = vms?.filter((vm) => vm.status === 'running').length || 0;
  const stoppedVMs = vms?.filter((vm) => vm.status === 'stopped').length || 0;
  const templateVMs = vms?.filter((vm) => vm.template).length || 0;

  return (
    <>
      {/* Stats */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        <StatCard label="Total VMs" value={vms?.length || 0} />
        <StatCard label="Running" value={runningVMs} color="green" />
        <StatCard label="Stopped" value={stoppedVMs} color="gray" />
        <StatCard label="Templates" value={templateVMs} color="blue" />
      </div>

      {/* Refresh Button */}
      <div className="flex justify-end mb-4">
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="flex items-center gap-2 px-3 py-2 text-sm bg-white border rounded-lg hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* VM Grid */}
      {vms && vms.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {vms
            .filter((vm) => !vm.template)
            .sort((a, b) => a.vmid - b.vmid)
            .map((vm) => (
              <ProxmoxVMCard
                key={vm.vmid}
                vm={vm}
                onStart={() => startMutation.mutate(vm.vmid)}
                onStop={() => stopMutation.mutate(vm.vmid)}
                onReboot={() => rebootMutation.mutate(vm.vmid)}
                isLoading={
                  startMutation.isPending || stopMutation.isPending || rebootMutation.isPending
                }
              />
            ))}
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow p-8 text-center text-gray-500">
          No VMs found in Proxmox
        </div>
      )}
    </>
  );
}

function ProxmoxVMCard({
  vm,
  onStart,
  onStop,
  onReboot,
  isLoading,
}: {
  vm: ProxmoxVM;
  onStart: () => void;
  onStop: () => void;
  onReboot: () => void;
  isLoading: boolean;
}) {
  const isRunning = vm.status === 'running';
  const cpuPercent = (vm.cpu * 100).toFixed(1);
  const memPercent = vm.maxmem > 0 ? ((vm.mem / vm.maxmem) * 100).toFixed(1) : '0';
  const diskPercent = vm.maxdisk > 0 ? ((vm.disk / vm.maxdisk) * 100).toFixed(1) : '0';

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const formatUptime = (seconds: number) => {
    if (seconds === 0) return '-';
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  };

  return (
    <div className="bg-white border rounded-lg p-4 shadow-sm">
      {/* Header */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-3">
          <div
            className={`p-2 rounded-lg ${vm.type === 'qemu' ? 'bg-blue-100' : 'bg-green-100'}`}
          >
            <Monitor
              className={`h-5 w-5 ${vm.type === 'qemu' ? 'text-blue-600' : 'text-green-600'}`}
            />
          </div>
          <div>
            <div className="font-medium">{vm.name}</div>
            <div className="text-xs text-gray-500">
              ID: {vm.vmid} | Node: {vm.node} | {vm.type.toUpperCase()}
            </div>
          </div>
        </div>
        <ProxmoxStatusBadge status={vm.status} />
      </div>

      {/* Resource Usage */}
      <div className="space-y-2 mb-4">
        <ResourceBar
          icon={Cpu}
          label="CPU"
          value={`${cpuPercent}%`}
          percent={parseFloat(cpuPercent)}
          subtext={`${vm.cpus} cores`}
        />
        <ResourceBar
          icon={MemoryStick}
          label="Memory"
          value={formatBytes(vm.mem)}
          percent={parseFloat(memPercent)}
          subtext={`/ ${formatBytes(vm.maxmem)}`}
        />
        <ResourceBar
          icon={HardDrive}
          label="Disk"
          value={formatBytes(vm.disk)}
          percent={parseFloat(diskPercent)}
          subtext={`/ ${formatBytes(vm.maxdisk)}`}
        />
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between pt-3 border-t">
        <div className="text-xs text-gray-500">Uptime: {formatUptime(vm.uptime)}</div>
        <div className="flex gap-1">
          {isRunning ? (
            <>
              <button
                onClick={onStop}
                disabled={isLoading}
                className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded disabled:opacity-50"
                title="Shutdown"
              >
                <Square className="h-4 w-4" />
              </button>
              <button
                onClick={onReboot}
                disabled={isLoading}
                className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded disabled:opacity-50"
                title="Reboot"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </>
          ) : (
            <button
              onClick={onStart}
              disabled={isLoading}
              className="p-1.5 text-gray-500 hover:text-green-600 hover:bg-green-50 rounded disabled:opacity-50"
              title="Start"
            >
              <Play className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ResourceBar({
  icon: Icon,
  label,
  value,
  percent,
  subtext,
}: {
  icon: typeof Cpu;
  label: string;
  value: string;
  percent: number;
  subtext: string;
}) {
  const clampedPercent = Math.min(100, Math.max(0, percent));
  const barColor =
    clampedPercent > 90 ? 'bg-red-500' : clampedPercent > 70 ? 'bg-yellow-500' : 'bg-blue-500';

  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <div className="flex items-center gap-1 text-gray-600">
          <Icon className="h-3 w-3" />
          <span>{label}</span>
        </div>
        <div className="text-gray-900">
          {value} <span className="text-gray-400">{subtext}</span>
        </div>
      </div>
      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
        <div
          className={`h-full ${barColor} transition-all duration-300`}
          style={{ width: `${clampedPercent}%` }}
        />
      </div>
    </div>
  );
}

function ProxmoxStatusBadge({ status }: { status: ProxmoxVM['status'] }) {
  const config = {
    running: { color: 'text-green-600', bg: 'bg-green-100', label: 'Running' },
    stopped: { color: 'text-gray-600', bg: 'bg-gray-100', label: 'Stopped' },
    paused: { color: 'text-yellow-600', bg: 'bg-yellow-100', label: 'Paused' },
    unknown: { color: 'text-gray-400', bg: 'bg-gray-100', label: 'Unknown' },
  };

  const { color, bg, label } = config[status];

  return (
    <div className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs ${bg}`}>
      <div className={`w-1.5 h-1.5 rounded-full ${color.replace('text-', 'bg-')}`} />
      <span className={color}>{label}</span>
    </div>
  );
}

// ============================================
// Shared Components
// ============================================

function StatCard({
  label,
  value,
  color = 'gray',
}: {
  label: string;
  value: number;
  color?: 'gray' | 'green' | 'blue' | 'red';
}) {
  const colorClasses = {
    gray: 'bg-gray-50 text-gray-700',
    green: 'bg-green-50 text-green-700',
    blue: 'bg-blue-50 text-blue-700',
    red: 'bg-red-50 text-red-700',
  };

  return (
    <div className={`rounded-lg p-4 ${colorClasses[color]}`}>
      <div className="text-sm font-medium">{label}</div>
      <div className="text-2xl font-bold">{value}</div>
    </div>
  );
}

function AdminResourceView({ resources }: { resources: Resource[] }) {
  const byTenant = resources.reduce(
    (acc, resource) => {
      const tenantName = resource.tenant?.name || 'Unknown';
      if (!acc[tenantName]) {
        acc[tenantName] = [];
      }
      acc[tenantName].push(resource);
      return acc;
    },
    {} as Record<string, Resource[]>
  );

  if (resources.length === 0) {
    return (
      <div className="bg-white rounded-lg shadow p-8 text-center text-gray-500">
        No resources provisioned yet
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {Object.entries(byTenant).map(([tenantName, tenantResources]) => (
        <div key={tenantName} className="bg-white rounded-lg shadow">
          <div className="px-6 py-4 border-b">
            <h2 className="font-semibold text-lg">{tenantName}</h2>
          </div>
          <div className="p-4">
            <ResourceGrid resources={tenantResources} />
          </div>
        </div>
      ))}
    </div>
  );
}

function TenantResourceView({ resources }: { resources: Resource[] }) {
  if (resources.length === 0) {
    return (
      <div className="bg-white rounded-lg shadow p-8 text-center text-gray-500">
        No resources provisioned yet. Start a provisioning job to create your infrastructure.
      </div>
    );
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <ResourceGrid resources={resources} />
    </div>
  );
}

function ResourceGrid({ resources }: { resources: Resource[] }) {
  const sorted = [...resources].sort((a, b) => {
    const order = { VM_DB: 0, VM_WEB: 1, VM_PROXY: 2 };
    return order[a.type] - order[b.type];
  });

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {sorted.map((resource) => (
        <ResourceCard key={resource.id} resource={resource} />
      ))}
    </div>
  );
}

function ResourceCard({ resource }: { resource: Resource }) {
  const typeConfig = {
    VM_DB: {
      icon: Database,
      label: 'Database VM',
      description: 'Oracle DB + APEX',
      color: 'text-orange-600',
      bgColor: 'bg-orange-100',
    },
    VM_WEB: {
      icon: Server,
      label: 'Web VM',
      description: 'Tomcat + ORDS',
      color: 'text-blue-600',
      bgColor: 'bg-blue-100',
    },
    VM_PROXY: {
      icon: Globe,
      label: 'Proxy VM',
      description: 'Traefik + Cloudflared',
      color: 'text-purple-600',
      bgColor: 'bg-purple-100',
    },
  };

  const config = typeConfig[resource.type];
  const Icon = config.icon;

  return (
    <div className="border rounded-lg p-4">
      <div className="flex items-start gap-3">
        <div className={`p-2 rounded-lg ${config.bgColor}`}>
          <Icon className={config.color} size={24} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-medium">{config.label}</div>
          <div className="text-sm text-gray-500">{config.description}</div>
        </div>
        <StatusBadge status={resource.status} />
      </div>

      <div className="mt-4 space-y-2 text-sm">
        {resource.ipAddress && (
          <div className="flex justify-between">
            <span className="text-gray-500">IP Address</span>
            <span className="font-mono">{resource.ipAddress}</span>
          </div>
        )}
        {resource.vmId && (
          <div className="flex justify-between">
            <span className="text-gray-500">VM ID</span>
            <span className="font-mono">{resource.vmId}</span>
          </div>
        )}
        {resource.proxmoxNode && (
          <div className="flex justify-between">
            <span className="text-gray-500">Node</span>
            <span>{resource.proxmoxNode}</span>
          </div>
        )}
        {resource.metadata && (
          <>
            {(resource.metadata as { cpu?: number }).cpu && (
              <div className="flex justify-between">
                <span className="text-gray-500">CPU</span>
                <span>{(resource.metadata as { cpu: number }).cpu} cores</span>
              </div>
            )}
            {(resource.metadata as { memory?: number }).memory && (
              <div className="flex justify-between">
                <span className="text-gray-500">Memory</span>
                <span>{(resource.metadata as { memory: number }).memory} MB</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: Resource['status'] }) {
  const config = {
    PENDING: { icon: Clock, color: 'text-gray-500', bg: 'bg-gray-100', label: 'Pending' },
    CREATING: { icon: Clock, color: 'text-blue-500', bg: 'bg-blue-100', label: 'Creating' },
    RUNNING: { icon: CheckCircle, color: 'text-green-500', bg: 'bg-green-100', label: 'Running' },
    STOPPED: { icon: XCircle, color: 'text-yellow-500', bg: 'bg-yellow-100', label: 'Stopped' },
    ERROR: { icon: AlertCircle, color: 'text-red-500', bg: 'bg-red-100', label: 'Error' },
    DESTROYING: { icon: Clock, color: 'text-orange-500', bg: 'bg-orange-100', label: 'Destroying' },
    DESTROYED: { icon: XCircle, color: 'text-gray-400', bg: 'bg-gray-100', label: 'Destroyed' },
  };

  const { icon: Icon, color, bg, label } = config[status];

  return (
    <div className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs ${bg}`}>
      <Icon className={color} size={12} />
      <span className={color}>{label}</span>
    </div>
  );
}
