import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Database, Plus, RefreshCw, Trash2, CheckCircle, XCircle, AlertCircle, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import { TableRowSkeleton } from '../components/Skeleton';

interface SharedDatabase {
  id: string;
  name: string;
  description?: string;
  hostname: string;
  port: number;
  serviceName: string;
  secretProvider: string;
  ordsBaseUrl?: string;
  maxWorkspaces: number;
  oracleVersion?: string;
  apexVersion?: string;
  status: string;
  lastCheckedAt?: string;
  lastError?: string;
  createdAt: string;
  _count: { workspaces: number };
}

interface CreateFormData {
  name: string;
  hostname: string;
  port: number;
  serviceName: string;
  sysPassword: string;
  secretProvider: string;
  ordsBaseUrl: string;
  maxWorkspaces: number;
  description: string;
}

const initialForm: CreateFormData = {
  name: '',
  hostname: '',
  port: 1521,
  serviceName: 'FREEPDB1',
  sysPassword: '',
  secretProvider: 'openbao',
  ordsBaseUrl: '',
  maxWorkspaces: 50,
  description: '',
};

const statusColors: Record<string, string> = {
  PENDING: 'bg-gray-100 text-gray-800',
  VALIDATING: 'bg-blue-100 text-blue-800',
  ACTIVE: 'bg-green-100 text-green-800',
  FULL: 'bg-yellow-100 text-yellow-800',
  MAINTENANCE: 'bg-orange-100 text-orange-800',
  ERROR: 'bg-red-100 text-red-800',
};

export default function SharedDatabases() {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<CreateFormData>(initialForm);
  const queryClient = useQueryClient();
  const toast = useToast();

  const { data: databases, isLoading } = useQuery<SharedDatabase[]>({
    queryKey: ['shared-databases'],
    queryFn: () => api.get('/shared-databases'),
  });

  const createMutation = useMutation({
    mutationFn: (data: CreateFormData) => api.post('/shared-databases', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shared-databases'] });
      toast.success('Shared database registered');
      setShowForm(false);
      setForm(initialForm);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const validateMutation = useMutation({
    mutationFn: (id: string) => api.post<{ success: boolean; oracleVersion?: string; error?: string }>(`/shared-databases/${id}/validate`),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['shared-databases'] });
      if (result.success) {
        toast.success(`Connection validated. Oracle: ${result.oracleVersion}`);
      } else {
        toast.error(`Validation failed: ${result.error}`);
      }
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/shared-databases/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shared-databases'] });
      toast.success('Database deleted');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate(form);
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Shared Databases</h1>
          <p className="text-gray-500 mt-1">Manage Oracle databases for shared APEX hosting</p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          <Plus size={16} />
          Register Database
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4">Register New Shared Database</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
              <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Hostname</label>
              <input type="text" required value={form.hostname} onChange={(e) => setForm({ ...form, hostname: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Port</label>
              <input type="number" value={form.port} onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Service Name</label>
              <input type="text" value={form.serviceName} onChange={(e) => setForm({ ...form, serviceName: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">SYS Password</label>
              <input type="password" required value={form.sysPassword} onChange={(e) => setForm({ ...form, sysPassword: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Max Workspaces</label>
              <input type="number" value={form.maxWorkspaces} onChange={(e) => setForm({ ...form, maxWorkspaces: Number(e.target.value) })}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">ORDS Base URL</label>
              <input type="text" placeholder="https://ords.example.com/ords" value={form.ordsBaseUrl} onChange={(e) => setForm({ ...form, ordsBaseUrl: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
              <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" />
            </div>
          </div>
          <div className="flex gap-3 mt-4">
            <button type="submit" disabled={createMutation.isPending}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
              {createMutation.isPending ? 'Registering...' : 'Register'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 bg-gray-200 rounded-lg hover:bg-gray-300">
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Name</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Host</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Workspaces</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Version</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {isLoading && Array.from({ length: 3 }).map((_, i) => <TableRowSkeleton key={i} columns={6} />)}
            {databases?.map((db) => (
              <tr key={db.id} className="hover:bg-gray-50">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-2">
                    <Database size={16} className="text-gray-400" />
                    <div>
                      <div className="font-medium text-gray-900">{db.name}</div>
                      {db.description && <div className="text-sm text-gray-500">{db.description}</div>}
                    </div>
                  </div>
                </td>
                <td className="px-6 py-4 text-sm text-gray-500">{db.hostname}:{db.port}/{db.serviceName}</td>
                <td className="px-6 py-4">
                  <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${statusColors[db.status] || 'bg-gray-100'}`}>
                    {db.status === 'ACTIVE' && <CheckCircle size={12} />}
                    {db.status === 'ERROR' && <XCircle size={12} />}
                    {db.status === 'PENDING' && <AlertCircle size={12} />}
                    {db.status}
                  </span>
                </td>
                <td className="px-6 py-4 text-sm text-gray-500">
                  {db._count.workspaces} / {db.maxWorkspaces}
                </td>
                <td className="px-6 py-4 text-sm text-gray-500">{db.oracleVersion || '—'}</td>
                <td className="px-6 py-4 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <button onClick={() => validateMutation.mutate(db.id)} disabled={validateMutation.isPending}
                      className="p-1.5 text-blue-600 hover:bg-blue-50 rounded" title="Validate connection">
                      {validateMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                    </button>
                    <button onClick={() => { if (confirm('Delete this database?')) deleteMutation.mutate(db.id); }}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded" title="Delete">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!isLoading && databases?.length === 0 && (
              <tr><td colSpan={6} className="px-6 py-12 text-center text-gray-500">No shared databases registered</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
