import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, XCircle, Clock, MessageSquare, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import { TableRowSkeleton } from '../components/Skeleton';

interface WorkspaceRequest {
  id: string;
  workspaceName: string;
  plan: string;
  requestedSubdomain?: string;
  status: string;
  reviewNote?: string;
  createdAt: string;
  requester: { id: string; name: string; email: string };
  workspace?: { id: string; name: string; status: string };
}

const statusStyles: Record<string, { color: string; icon: React.ReactNode }> = {
  PENDING: { color: 'bg-yellow-100 text-yellow-800', icon: <Clock size={12} /> },
  APPROVED: { color: 'bg-blue-100 text-blue-800', icon: <CheckCircle size={12} /> },
  PROVISIONING: { color: 'bg-blue-100 text-blue-800', icon: <Loader2 size={12} className="animate-spin" /> },
  REJECTED: { color: 'bg-red-100 text-red-800', icon: <XCircle size={12} /> },
  COMPLETED: { color: 'bg-green-100 text-green-800', icon: <CheckCircle size={12} /> },
  FAILED: { color: 'bg-red-100 text-red-800', icon: <XCircle size={12} /> },
};

export default function WorkspaceRequests() {
  const [reviewNote, setReviewNote] = useState<Record<string, string>>({});
  const queryClient = useQueryClient();
  const toast = useToast();

  const { data: requests, isLoading } = useQuery<WorkspaceRequest[]>({
    queryKey: ['workspace-requests'],
    queryFn: () => api.get('/workspace-requests'),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, action, reviewNote }: { id: string; action: 'APPROVE' | 'REJECT'; reviewNote?: string }) =>
      api.post(`/workspace-requests/${id}/review`, { action, reviewNote }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['workspace-requests'] });
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      toast.success(`Request ${vars.action === 'APPROVE' ? 'approved' : 'rejected'}`);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const pendingRequests = requests?.filter(r => r.status === 'PENDING') || [];
  const otherRequests = requests?.filter(r => r.status !== 'PENDING') || [];

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Workspace Requests</h1>
        <p className="text-gray-500 mt-1">Review and manage workspace provisioning requests</p>
      </div>

      {/* Pending Requests */}
      {pendingRequests.length > 0 && (
        <div className="mb-8">
          <h2 className="text-lg font-semibold text-gray-900 mb-3">Pending Review ({pendingRequests.length})</h2>
          <div className="space-y-4">
            {pendingRequests.map((req) => (
              <div key={req.id} className="bg-white rounded-lg shadow p-6">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-medium text-gray-900">{req.workspaceName}</h3>
                    <p className="text-sm text-gray-500 mt-1">
                      Requested by <span className="font-medium">{req.requester.name}</span> ({req.requester.email})
                    </p>
                    <div className="flex items-center gap-4 mt-2 text-sm text-gray-600">
                      <span>Plan: <span className="font-medium">{req.plan}</span></span>
                      {req.requestedSubdomain && (
                        <span>Subdomain: <span className="font-medium">{req.requestedSubdomain}.apex.armands.dev</span></span>
                      )}
                      <span>{new Date(req.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                  <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${statusStyles.PENDING.color}`}>
                    {statusStyles.PENDING.icon}
                    PENDING
                  </span>
                </div>
                <div className="mt-4 flex items-center gap-3">
                  <div className="flex-1">
                    <input
                      type="text"
                      placeholder="Review note (optional)"
                      value={reviewNote[req.id] || ''}
                      onChange={(e) => setReviewNote({ ...reviewNote, [req.id]: e.target.value })}
                      className="w-full px-3 py-2 text-sm border rounded-lg focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <button
                    onClick={() => reviewMutation.mutate({ id: req.id, action: 'APPROVE', reviewNote: reviewNote[req.id] })}
                    disabled={reviewMutation.isPending}
                    className="flex items-center gap-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 text-sm"
                  >
                    <CheckCircle size={14} /> Approve
                  </button>
                  <button
                    onClick={() => reviewMutation.mutate({ id: req.id, action: 'REJECT', reviewNote: reviewNote[req.id] })}
                    disabled={reviewMutation.isPending}
                    className="flex items-center gap-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50 text-sm"
                  >
                    <XCircle size={14} /> Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* All Requests History */}
      <h2 className="text-lg font-semibold text-gray-900 mb-3">
        {pendingRequests.length > 0 ? 'Request History' : 'All Requests'}
      </h2>
      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Workspace</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Requester</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Plan</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Note</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {isLoading && Array.from({ length: 3 }).map((_, i) => <TableRowSkeleton key={i} columns={6} />)}
            {(pendingRequests.length > 0 ? otherRequests : requests)?.map((req) => {
              const style = statusStyles[req.status] || statusStyles.PENDING;
              return (
                <tr key={req.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 font-medium text-gray-900">{req.workspaceName}</td>
                  <td className="px-6 py-4 text-sm text-gray-500">{req.requester.name}</td>
                  <td className="px-6 py-4 text-sm text-gray-500">{req.plan}</td>
                  <td className="px-6 py-4">
                    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${style.color}`}>
                      {style.icon} {req.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-500">
                    {req.reviewNote && (
                      <span className="flex items-center gap-1"><MessageSquare size={12} /> {req.reviewNote}</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-500">{new Date(req.createdAt).toLocaleDateString()}</td>
                </tr>
              );
            })}
            {!isLoading && requests?.length === 0 && (
              <tr><td colSpan={6} className="px-6 py-12 text-center text-gray-500">No workspace requests</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
