import { useQuery } from '@tanstack/react-query';
import { Server, Database, Globe, AlertCircle, CheckCircle, Clock, XCircle } from 'lucide-react';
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

export default function Resources() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const { data: resources, isLoading } = useQuery<Resource[]>({
    queryKey: ['resources'],
    queryFn: () => api.get('/resources'),
  });

  const { data: stats } = useQuery<ResourceStats>({
    queryKey: ['resource-stats'],
    queryFn: () => api.get('/resources/stats/summary'),
    enabled: isAdmin,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Loading resources...</div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Resources</h1>

      {isAdmin && stats && (
        <div className="grid grid-cols-4 gap-4 mb-6">
          <StatCard label="Total VMs" value={stats.total} />
          <StatCard
            label="Running"
            value={stats.byStatus?.RUNNING || 0}
            color="green"
          />
          <StatCard
            label="Creating"
            value={stats.byStatus?.CREATING || 0}
            color="blue"
          />
          <StatCard
            label="Errors"
            value={stats.byStatus?.ERROR || 0}
            color="red"
          />
        </div>
      )}

      {/* Group resources by tenant for admin view */}
      {isAdmin ? (
        <AdminResourceView resources={resources || []} />
      ) : (
        <TenantResourceView resources={resources || []} />
      )}
    </div>
  );
}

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
  // Group by tenant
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
  // Sort by type: DB, WEB, PROXY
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
