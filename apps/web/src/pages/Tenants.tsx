import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Play, Server, Database, Globe, Settings, ChevronDown, ChevronRight, CheckCircle, Clock, AlertCircle, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import { TableRowSkeleton } from '../components/Skeleton';

interface Resource {
  id: string;
  type: 'VM_PROXY' | 'VM_WEB' | 'VM_DB';
  name: string;
  vmId: number | null;
  ipAddress: string | null;
  status: 'PENDING' | 'CREATING' | 'RUNNING' | 'STOPPED' | 'ERROR' | 'DESTROYING' | 'DESTROYED';
}

interface Tenant {
  id: string;
  name: string;
  email: string;
  secretProvider: string;
  proxmoxNode: string;
  networkPrefix: string;
  vmIdOffset: number;
  status: string;
  createdAt: string;
  _count?: { jobs: number };
}

interface SuggestedConfig {
  networkPrefix: string;
  vmIdOffset: number;
  proxmoxNode: string;
}

type ProvisionType = 'PROVISION_FULL' | 'PROVISION_DB' | 'PROVISION_WEB' | 'PROVISION_PROXY' | 'DESTROY';

export default function Tenants() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [showForm, setShowForm] = useState(false);
  const [provisionDialog, setProvisionDialog] = useState<{ tenant: Tenant; open: boolean } | null>(null);
  const [expandedTenant, setExpandedTenant] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const { data: tenants, isLoading } = useQuery<Tenant[]>({
    queryKey: ['tenants'],
    queryFn: () => api.get('/tenants'),
  });

  const { data: suggestedConfig } = useQuery<SuggestedConfig>({
    queryKey: ['suggested-config'],
    queryFn: () => api.get('/tenants/suggest/config'),
    enabled: showForm,
  });

  const createMutation = useMutation({
    mutationFn: (data: Partial<Tenant>) => api.post<Tenant>('/tenants', data),
    onSuccess: (tenant) => {
      queryClient.invalidateQueries({ queryKey: ['tenants'] });
      queryClient.invalidateQueries({ queryKey: ['suggested-config'] });
      setShowForm(false);
      toast.success(`Tenant "${tenant.name}" created successfully`);
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to create tenant');
    },
  });

  const provisionMutation = useMutation({
    mutationFn: ({ tenantId, type }: { tenantId: string; type: ProvisionType }) =>
      api.post('/jobs', { tenantId, type }),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      setProvisionDialog(null);
      const typeLabel = variables.type.replace('PROVISION_', '').replace('_', ' ');
      toast.success(`${typeLabel} job queued successfully`);
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to start provisioning');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (tenantId: string) => api.delete(`/tenants/${tenantId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenants'] });
      toast.success('Tenant deleted successfully');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to delete tenant');
    },
  });

  const validateForm = (data: Record<string, string>): Record<string, string> => {
    const errors: Record<string, string> = {};

    if (!data.name?.trim()) {
      errors.name = 'Tenant name is required';
    } else if (data.name.length < 2) {
      errors.name = 'Name must be at least 2 characters';
    }

    if (!data.email?.trim()) {
      errors.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      errors.email = 'Please enter a valid email address';
    }

    if (!data.networkPrefix?.trim()) {
      errors.networkPrefix = 'Network prefix is required';
    } else if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(data.networkPrefix)) {
      errors.networkPrefix = 'Invalid format (e.g., 192.168.100)';
    }

    const vmIdOffset = parseInt(data.vmIdOffset, 10);
    if (isNaN(vmIdOffset) || vmIdOffset < 100 || vmIdOffset > 9000) {
      errors.vmIdOffset = 'VM ID offset must be between 100 and 9000';
    }

    return errors;
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const data = {
      name: formData.get('name') as string,
      email: formData.get('email') as string,
      secretProvider: formData.get('secretProvider') as string,
      proxmoxNode: formData.get('proxmoxNode') as string,
      networkPrefix: formData.get('networkPrefix') as string,
      vmIdOffset: formData.get('vmIdOffset') as string,
    };

    const errors = validateForm(data);
    setFormErrors(errors);

    if (Object.keys(errors).length > 0) {
      return;
    }

    createMutation.mutate({
      ...data,
      vmIdOffset: parseInt(data.vmIdOffset, 10),
    });
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold">Tenants</h1>
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
        >
          <Plus size={20} />
          New Tenant
        </button>
      </div>

      {/* Create Tenant Form */}
      {showForm && (
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4">Create Tenant</h2>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">
                  Name <span className="text-red-500">*</span>
                </label>
                <input
                  name="name"
                  type="text"
                  className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                    formErrors.name
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
                  }`}
                  placeholder="Tenant name"
                  onChange={() => formErrors.name && setFormErrors((e) => ({ ...e, name: '' }))}
                />
                {formErrors.name && (
                  <p className="mt-1 text-sm text-red-600">{formErrors.name}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">
                  Email <span className="text-red-500">*</span>
                </label>
                <input
                  name="email"
                  type="email"
                  className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                    formErrors.email
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
                  }`}
                  placeholder="admin@tenant.com"
                  onChange={() => formErrors.email && setFormErrors((e) => ({ ...e, email: '' }))}
                />
                {formErrors.email && (
                  <p className="mt-1 text-sm text-red-600">{formErrors.email}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Secret Provider</label>
                <select
                  name="secretProvider"
                  defaultValue="bitwarden"
                  className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                >
                  <option value="bitwarden">Bitwarden</option>
                  <option value="vault">HashiCorp Vault</option>
                  <option value="aws">AWS Secrets Manager</option>
                  <option value="azure">Azure Key Vault</option>
                  <option value="gcp">GCP Secret Manager</option>
                  <option value="1password">1Password</option>
                  <option value="doppler">Doppler</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Proxmox Node</label>
                <input
                  name="proxmoxNode"
                  type="text"
                  defaultValue={suggestedConfig?.proxmoxNode || 'pve'}
                  className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">
                  Network Prefix <span className="text-red-500">*</span>
                  {suggestedConfig && (
                    <span className="ml-2 text-xs text-green-600">(suggested: {suggestedConfig.networkPrefix})</span>
                  )}
                </label>
                <input
                  name="networkPrefix"
                  type="text"
                  defaultValue={suggestedConfig?.networkPrefix || '192.168.100'}
                  className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                    formErrors.networkPrefix
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
                  }`}
                  placeholder="192.168.100"
                  onChange={() => formErrors.networkPrefix && setFormErrors((e) => ({ ...e, networkPrefix: '' }))}
                />
                {formErrors.networkPrefix && (
                  <p className="mt-1 text-sm text-red-600">{formErrors.networkPrefix}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">
                  VM ID Offset <span className="text-red-500">*</span>
                  {suggestedConfig && (
                    <span className="ml-2 text-xs text-green-600">(suggested: {suggestedConfig.vmIdOffset})</span>
                  )}
                </label>
                <input
                  name="vmIdOffset"
                  type="number"
                  min={100}
                  max={9000}
                  defaultValue={suggestedConfig?.vmIdOffset || 100}
                  className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                    formErrors.vmIdOffset
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
                  }`}
                  onChange={() => formErrors.vmIdOffset && setFormErrors((e) => ({ ...e, vmIdOffset: '' }))}
                />
                {formErrors.vmIdOffset && (
                  <p className="mt-1 text-sm text-red-600">{formErrors.vmIdOffset}</p>
                )}
              </div>
            </div>
            {createMutation.error && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {(createMutation.error as Error).message}
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {createMutation.isPending ? 'Creating...' : 'Create'}
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Provision Dialog */}
      {provisionDialog?.open && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-md">
            <h2 className="text-lg font-semibold mb-4">
              Provision: {provisionDialog.tenant.name}
            </h2>
            <p className="text-gray-600 text-sm mb-4">
              Select what to provision for this tenant:
            </p>
            <div className="space-y-2">
              <ProvisionButton
                icon={<Settings size={20} />}
                label="Full Stack"
                description="Proxy + Web + Database"
                onClick={() => provisionMutation.mutate({ tenantId: provisionDialog.tenant.id, type: 'PROVISION_FULL' })}
                loading={provisionMutation.isPending}
                variant="primary"
              />
              <ProvisionButton
                icon={<Database size={20} />}
                label="Database Only"
                description="Oracle DB + APEX"
                onClick={() => provisionMutation.mutate({ tenantId: provisionDialog.tenant.id, type: 'PROVISION_DB' })}
                loading={provisionMutation.isPending}
              />
              <ProvisionButton
                icon={<Server size={20} />}
                label="Web Only"
                description="Tomcat + ORDS"
                onClick={() => provisionMutation.mutate({ tenantId: provisionDialog.tenant.id, type: 'PROVISION_WEB' })}
                loading={provisionMutation.isPending}
              />
              <ProvisionButton
                icon={<Globe size={20} />}
                label="Proxy Only"
                description="Traefik + Cloudflared"
                onClick={() => provisionMutation.mutate({ tenantId: provisionDialog.tenant.id, type: 'PROVISION_PROXY' })}
                loading={provisionMutation.isPending}
              />
              <div className="border-t pt-2 mt-2">
                <ProvisionButton
                  icon={<Trash2 size={20} />}
                  label="Destroy All"
                  description="Remove all infrastructure"
                  onClick={() => {
                    if (confirm('Are you sure you want to destroy all infrastructure for this tenant?')) {
                      provisionMutation.mutate({ tenantId: provisionDialog.tenant.id, type: 'DESTROY' });
                    }
                  }}
                  loading={provisionMutation.isPending}
                  variant="danger"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                onClick={() => setProvisionDialog(null)}
                className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tenants Table */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase w-8"></th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Name</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Network</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Provider</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Jobs</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {isLoading && (
              <>
                <TableRowSkeleton columns={7} />
                <TableRowSkeleton columns={7} />
                <TableRowSkeleton columns={7} />
              </>
            )}
            {tenants?.map((tenant) => (
              <TenantRow
                key={tenant.id}
                tenant={tenant}
                expanded={expandedTenant === tenant.id}
                onToggle={() => setExpandedTenant(expandedTenant === tenant.id ? null : tenant.id)}
                onProvision={() => setProvisionDialog({ tenant, open: true })}
                onDelete={() => {
                  if (confirm(`Delete tenant "${tenant.name}"?`)) {
                    deleteMutation.mutate(tenant.id);
                  }
                }}
              />
            ))}
            {!isLoading && (!tenants || tenants.length === 0) && (
              <tr>
                <td colSpan={7} className="px-6 py-8 text-center text-gray-500">
                  No tenants yet. Create one to get started.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TenantRow({
  tenant,
  expanded,
  onToggle,
  onProvision,
  onDelete,
}: {
  tenant: Tenant;
  expanded: boolean;
  onToggle: () => void;
  onProvision: () => void;
  onDelete: () => void;
}) {
  const { data: resources } = useQuery<Resource[]>({
    queryKey: ['tenant-resources', tenant.id],
    queryFn: () => api.get(`/resources/tenant/${tenant.id}`),
    enabled: expanded,
  });

  return (
    <>
      <tr className={expanded ? 'bg-gray-50' : ''}>
        <td className="px-6 py-4">
          <button onClick={onToggle} className="text-gray-500 hover:text-gray-700">
            {expanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
          </button>
        </td>
        <td className="px-6 py-4 whitespace-nowrap">
          <div className="font-medium">{tenant.name}</div>
          <div className="text-sm text-gray-500">{tenant.email}</div>
        </td>
        <td className="px-6 py-4 whitespace-nowrap">
          <div className="font-mono text-sm">{tenant.networkPrefix}.0/24</div>
          <div className="text-xs text-gray-500">VM IDs: {tenant.vmIdOffset}+</div>
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-gray-500">{tenant.secretProvider}</td>
        <td className="px-6 py-4 whitespace-nowrap">
          <StatusBadge status={tenant.status} />
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-gray-500">{tenant._count?.jobs || 0}</td>
        <td className="px-6 py-4 whitespace-nowrap text-right">
          <button
            onClick={onProvision}
            className="text-green-600 hover:text-green-800 mr-3"
            title="Provision"
          >
            <Play size={18} />
          </button>
          <button
            onClick={onDelete}
            className="text-red-600 hover:text-red-800"
            title="Delete"
          >
            <Trash2 size={18} />
          </button>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={7} className="px-6 py-4 bg-gray-50 border-t-0">
            <TenantResourcesPanel resources={resources} tenant={tenant} />
          </td>
        </tr>
      )}
    </>
  );
}

function TenantResourcesPanel({ resources, tenant }: { resources?: Resource[]; tenant: Tenant }) {
  if (!resources) {
    return <div className="text-gray-500 text-sm">Loading resources...</div>;
  }

  if (resources.length === 0) {
    return (
      <div className="text-gray-500 text-sm">
        No resources provisioned yet. Click the play button to start provisioning.
      </div>
    );
  }

  const typeConfig = {
    VM_DB: { icon: Database, label: 'Database', color: 'text-orange-600', bgColor: 'bg-orange-100' },
    VM_WEB: { icon: Server, label: 'Web Server', color: 'text-blue-600', bgColor: 'bg-blue-100' },
    VM_PROXY: { icon: Globe, label: 'Proxy', color: 'text-purple-600', bgColor: 'bg-purple-100' },
  };

  // Sort by type: DB, WEB, PROXY
  const sorted = [...resources].sort((a, b) => {
    const order = { VM_DB: 0, VM_WEB: 1, VM_PROXY: 2 };
    return order[a.type] - order[b.type];
  });

  return (
    <div className="grid grid-cols-3 gap-4">
      {sorted.map((resource) => {
        const config = typeConfig[resource.type];
        const Icon = config.icon;
        const expectedIp = resource.type === 'VM_DB' ? `${tenant.networkPrefix}.30` :
                          resource.type === 'VM_WEB' ? `${tenant.networkPrefix}.20` :
                          `${tenant.networkPrefix}.10`;

        return (
          <div key={resource.id} className="bg-white rounded-lg border p-3">
            <div className="flex items-center gap-2 mb-2">
              <div className={`p-1.5 rounded ${config.bgColor}`}>
                <Icon className={config.color} size={16} />
              </div>
              <span className="font-medium text-sm">{config.label}</span>
              <ResourceStatusBadge status={resource.status} />
            </div>
            <div className="text-xs space-y-1 text-gray-600">
              {resource.vmId && (
                <div className="flex justify-between">
                  <span>VM ID:</span>
                  <span className="font-mono">{resource.vmId}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>IP:</span>
                <span className="font-mono">{resource.ipAddress || expectedIp}</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ResourceStatusBadge({ status }: { status: Resource['status'] }) {
  const config = {
    PENDING: { icon: Clock, color: 'text-gray-500', label: 'Pending' },
    CREATING: { icon: Clock, color: 'text-blue-500', label: 'Creating' },
    RUNNING: { icon: CheckCircle, color: 'text-green-500', label: 'Running' },
    STOPPED: { icon: XCircle, color: 'text-yellow-500', label: 'Stopped' },
    ERROR: { icon: AlertCircle, color: 'text-red-500', label: 'Error' },
    DESTROYING: { icon: Clock, color: 'text-orange-500', label: 'Destroying' },
    DESTROYED: { icon: XCircle, color: 'text-gray-400', label: 'Destroyed' },
  };

  const { icon: Icon, color, label } = config[status];

  return (
    <span className={`flex items-center gap-1 text-xs ml-auto ${color}`}>
      <Icon size={12} />
      {label}
    </span>
  );
}

function ProvisionButton({
  icon,
  label,
  description,
  onClick,
  loading,
  variant = 'default',
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  onClick: () => void;
  loading: boolean;
  variant?: 'default' | 'primary' | 'danger';
}) {
  const variants = {
    default: 'bg-gray-50 hover:bg-gray-100 text-gray-700',
    primary: 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200',
    danger: 'bg-red-50 hover:bg-red-100 text-red-700 border-red-200',
  };

  return (
    <button
      onClick={onClick}
      disabled={loading}
      className={`w-full flex items-center gap-3 p-3 rounded-lg border transition-colors disabled:opacity-50 ${variants[variant]}`}
    >
      {icon}
      <div className="text-left">
        <div className="font-medium">{label}</div>
        <div className="text-xs opacity-70">{description}</div>
      </div>
    </button>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    PENDING: 'bg-yellow-100 text-yellow-800',
    ACTIVE: 'bg-green-100 text-green-800',
    SUSPENDED: 'bg-red-100 text-red-800',
    DELETED: 'bg-gray-100 text-gray-800',
  };

  return (
    <span className={`px-2 py-1 text-xs font-medium rounded-full ${colors[status] || 'bg-gray-100'}`}>
      {status}
    </span>
  );
}
