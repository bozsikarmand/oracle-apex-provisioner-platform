import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Plus, ExternalLink, Trash2, Clock, CheckCircle, XCircle, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { CardSkeleton } from '../components/Skeleton';

interface Workspace {
  id: string;
  name: string;
  schemaName: string;
  plan: string;
  status: string;
  customSubdomain?: string;
  adminEmail: string;
  createdAt: string;
  sharedDatabase: { id: string; name: string; hostname: string; ordsBaseUrl?: string };
  owner: { id: string; name: string; email: string };
}

interface WorkspaceRequest {
  id: string;
  workspaceName: string;
  plan: string;
  status: string;
  reviewNote?: string;
  createdAt: string;
}

const statusStyles: Record<string, { color: string; bg: string }> = {
  CREATING: { color: 'text-blue-700', bg: 'bg-blue-100' },
  ACTIVE: { color: 'text-green-700', bg: 'bg-green-100' },
  SUSPENDED: { color: 'text-orange-700', bg: 'bg-orange-100' },
  DESTROYING: { color: 'text-red-700', bg: 'bg-red-100' },
  DESTROYED: { color: 'text-gray-700', bg: 'bg-gray-100' },
  ERROR: { color: 'text-red-700', bg: 'bg-red-100' },
};

const requestStatusIcons: Record<string, React.ReactNode> = {
  PENDING: <Clock size={14} className="text-yellow-500" />,
  APPROVED: <CheckCircle size={14} className="text-blue-500" />,
  PROVISIONING: <Loader2 size={14} className="text-blue-500 animate-spin" />,
  COMPLETED: <CheckCircle size={14} className="text-green-500" />,
  REJECTED: <XCircle size={14} className="text-red-500" />,
  FAILED: <XCircle size={14} className="text-red-500" />,
};

export default function MyWorkspaces() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const { data: workspaces, isLoading: wsLoading } = useQuery<Workspace[]>({
    queryKey: ['workspaces'],
    queryFn: () => api.get('/workspaces'),
  });

  const { data: requests, isLoading: reqLoading } = useQuery<WorkspaceRequest[]>({
    queryKey: ['workspace-requests'],
    queryFn: () => api.get('/workspace-requests'),
  });

  const destroyMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/workspaces/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      toast.success('Workspace destruction queued');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/workspace-requests/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workspace-requests'] });
      toast.success('Request cancelled');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const activeWorkspaces = workspaces?.filter(w => !['DESTROYED'].includes(w.status)) || [];
  const pendingRequests = requests?.filter(r => ['PENDING', 'APPROVED', 'PROVISIONING'].includes(r.status)) || [];

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">My Workspaces</h1>
          <p className="text-gray-500 mt-1">Your Oracle APEX workspaces</p>
        </div>
        <Link
          to="/new-workspace"
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          <Plus size={16} />
          Request New Workspace
        </Link>
      </div>

      {/* Pending Requests */}
      {pendingRequests.length > 0 && (
        <div className="mb-8">
          <h2 className="text-sm font-semibold text-gray-500 uppercase mb-3">Pending Requests</h2>
          <div className="space-y-3">
            {pendingRequests.map((req) => (
              <div key={req.id} className="bg-white rounded-lg shadow p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {requestStatusIcons[req.status]}
                  <div>
                    <span className="font-medium text-gray-900">{req.workspaceName}</span>
                    <span className="text-sm text-gray-500 ml-2">({req.plan})</span>
                  </div>
                  <span className="text-xs text-gray-400">{req.status}</span>
                </div>
                {req.status === 'PENDING' && (
                  <button
                    onClick={() => { if (confirm('Cancel this request?')) cancelMutation.mutate(req.id); }}
                    className="text-sm text-red-600 hover:text-red-700"
                  >
                    Cancel
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Workspaces */}
      {wsLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : activeWorkspaces.length === 0 && pendingRequests.length === 0 ? (
        <div className="bg-white rounded-lg shadow p-12 text-center">
          <p className="text-gray-500 mb-4">You don't have any workspaces yet.</p>
          <Link
            to="/new-workspace"
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            <Plus size={16} /> Request Your First Workspace
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {activeWorkspaces.map((ws) => {
            const style = statusStyles[ws.status] || statusStyles.ERROR;
            const ordsUrl = ws.sharedDatabase.ordsBaseUrl
              ? `${ws.sharedDatabase.ordsBaseUrl}/${ws.name.toLowerCase()}`
              : null;
            const subdomainUrl = ws.customSubdomain
              ? `https://${ws.customSubdomain}.apex.armands.dev`
              : null;
            const accessUrl = subdomainUrl || ordsUrl;

            return (
              <div key={ws.id} className="bg-white rounded-lg shadow hover:shadow-md transition-shadow">
                <div className="p-6">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-lg font-semibold text-gray-900">{ws.name}</h3>
                    <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${style.bg} ${style.color}`}>
                      {ws.status}
                    </span>
                  </div>
                  <div className="space-y-2 text-sm text-gray-500">
                    <div>Plan: <span className="font-medium text-gray-700">{ws.plan}</span></div>
                    <div>Schema: <span className="font-mono text-gray-700">{ws.schemaName}</span></div>
                    <div>Database: <span className="text-gray-700">{ws.sharedDatabase.name}</span></div>
                    {ws.customSubdomain && (
                      <div>Subdomain: <span className="text-gray-700">{ws.customSubdomain}.apex.armands.dev</span></div>
                    )}
                  </div>
                </div>
                <div className="px-6 py-3 bg-gray-50 rounded-b-lg flex items-center justify-between">
                  {accessUrl && ws.status === 'ACTIVE' ? (
                    <a href={accessUrl} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700">
                      <ExternalLink size={14} /> Open APEX
                    </a>
                  ) : (
                    <span className="text-sm text-gray-400">
                      {ws.status === 'ACTIVE' ? 'No ORDS URL configured' : `Status: ${ws.status}`}
                    </span>
                  )}
                  {(isAdmin || ws.status === 'ACTIVE') && !['DESTROYING', 'DESTROYED'].includes(ws.status) && (
                    <button
                      onClick={() => { if (confirm(`Delete workspace "${ws.name}"? This cannot be undone.`)) destroyMutation.mutate(ws.id); }}
                      className="p-1.5 text-red-500 hover:bg-red-50 rounded" title="Destroy workspace"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
