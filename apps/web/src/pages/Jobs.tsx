import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, X, ExternalLink, StopCircle, RotateCcw } from 'lucide-react';
import { api } from '../lib/api';
import { JobLogs } from '../components/JobLogs';
import { useToast } from '../lib/toast';
import { JobItemSkeleton } from '../components/Skeleton';

interface Job {
  id: string;
  type: string;
  status: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  tenant: {
    id: string;
    name: string;
    email: string;
  };
}

export default function Jobs() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);

  const { data: jobs, isLoading, refetch, isFetching } = useQuery<Job[]>({
    queryKey: ['jobs'],
    queryFn: () => api.get('/jobs'),
    refetchInterval: (query) => {
      // Poll more frequently if there are running jobs
      const data = query.state.data;
      const hasRunning = data?.some((j) => j.status === 'RUNNING' || j.status === 'QUEUED');
      return hasRunning ? 3000 : 10000;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (jobId: string) => api.post(`/jobs/${jobId}/cancel`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      if (selectedJob) {
        setSelectedJob({ ...selectedJob, status: 'CANCELLED' });
      }
      toast.success('Job cancelled successfully');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to cancel job');
    },
  });

  const retryMutation = useMutation({
    mutationFn: (jobId: string) => api.post<Job>(`/jobs/${jobId}/retry`),
    onSuccess: (newJob) => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      setSelectedJob(newJob);
      toast.success('Job retried successfully');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to retry job');
    },
  });

  const canCancel = (status: string) => ['PENDING', 'QUEUED', 'RUNNING'].includes(status);
  const canRetry = (status: string) => ['FAILED', 'CANCELLED'].includes(status);

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold">Jobs</h1>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="flex items-center gap-2 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 disabled:opacity-50"
        >
          <RefreshCw size={18} className={isFetching ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Jobs List */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 border-b">
            <h2 className="font-medium text-gray-700">All Jobs</h2>
          </div>
          <div className="divide-y divide-gray-200 max-h-[600px] overflow-y-auto">
            {isLoading && (
              <>
                <JobItemSkeleton />
                <JobItemSkeleton />
                <JobItemSkeleton />
                <JobItemSkeleton />
                <JobItemSkeleton />
              </>
            )}
            {jobs?.map((job) => (
              <div
                key={job.id}
                onClick={() => setSelectedJob(job)}
                className={`p-4 cursor-pointer hover:bg-gray-50 transition-colors ${
                  selectedJob?.id === job.id ? 'bg-blue-50 border-l-4 border-blue-500' : ''
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium">{job.tenant.name}</span>
                  <JobStatusBadge status={job.status} />
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-mono text-gray-600">{job.type}</span>
                  <span className="text-gray-500">{formatTime(job.createdAt)}</span>
                </div>
                {job.status === 'RUNNING' && (
                  <div className="mt-2">
                    <div className="h-1 bg-gray-200 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-500 animate-pulse w-full" />
                    </div>
                  </div>
                )}
                {job.error && (
                  <div className="mt-2 text-xs text-red-600 truncate">{job.error}</div>
                )}
              </div>
            ))}
            {!isLoading && (!jobs || jobs.length === 0) && (
              <div className="p-8 text-center text-gray-500">No jobs yet.</div>
            )}
          </div>
        </div>

        {/* Job Details */}
        <div className="bg-white rounded-lg shadow overflow-hidden">
          {selectedJob ? (
            <>
              <div className="px-4 py-3 bg-gray-50 border-b flex items-center justify-between">
                <div>
                  <h2 className="font-medium text-gray-700">Job Details</h2>
                  <p className="text-xs text-gray-500 font-mono">{selectedJob.id}</p>
                </div>
                <div className="flex items-center gap-2">
                  {canRetry(selectedJob.status) && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm('Are you sure you want to retry this job?')) {
                          retryMutation.mutate(selectedJob.id);
                        }
                      }}
                      disabled={retryMutation.isPending}
                      className="flex items-center gap-1 px-3 py-1.5 text-sm bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 disabled:opacity-50"
                    >
                      <RotateCcw size={16} />
                      {retryMutation.isPending ? 'Retrying...' : 'Retry'}
                    </button>
                  )}
                  {canCancel(selectedJob.status) && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm('Are you sure you want to cancel this job?')) {
                          cancelMutation.mutate(selectedJob.id);
                        }
                      }}
                      disabled={cancelMutation.isPending}
                      className="flex items-center gap-1 px-3 py-1.5 text-sm bg-red-100 text-red-700 rounded-lg hover:bg-red-200 disabled:opacity-50"
                    >
                      <StopCircle size={16} />
                      {cancelMutation.isPending ? 'Cancelling...' : 'Cancel'}
                    </button>
                  )}
                  <button
                    onClick={() => setSelectedJob(null)}
                    className="text-gray-400 hover:text-gray-600"
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>
              <div className="p-4 border-b space-y-3">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <label className="text-gray-500 text-xs">Tenant</label>
                    <div className="font-medium">{selectedJob.tenant.name}</div>
                  </div>
                  <div>
                    <label className="text-gray-500 text-xs">Type</label>
                    <div className="font-mono">{selectedJob.type}</div>
                  </div>
                  <div>
                    <label className="text-gray-500 text-xs">Status</label>
                    <div><JobStatusBadge status={selectedJob.status} /></div>
                  </div>
                  <div>
                    <label className="text-gray-500 text-xs">Duration</label>
                    <div>{getDuration(selectedJob)}</div>
                  </div>
                  <div>
                    <label className="text-gray-500 text-xs">Created</label>
                    <div>{new Date(selectedJob.createdAt).toLocaleString()}</div>
                  </div>
                  {selectedJob.startedAt && (
                    <div>
                      <label className="text-gray-500 text-xs">Started</label>
                      <div>{new Date(selectedJob.startedAt).toLocaleString()}</div>
                    </div>
                  )}
                </div>
                {selectedJob.error && (
                  <div className="p-3 bg-red-50 rounded-lg">
                    <label className="text-red-600 text-xs font-medium">Error</label>
                    <div className="text-red-700 text-sm">{selectedJob.error}</div>
                  </div>
                )}
              </div>
              {/* Live Logs */}
              <JobLogs jobId={selectedJob.id} />
            </>
          ) : (
            <div className="p-8 text-center text-gray-500">
              <ExternalLink size={48} className="mx-auto mb-4 opacity-20" />
              <p>Select a job to view details and logs</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function JobStatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    PENDING: 'bg-gray-100 text-gray-800',
    QUEUED: 'bg-blue-100 text-blue-800',
    RUNNING: 'bg-yellow-100 text-yellow-800',
    COMPLETED: 'bg-green-100 text-green-800',
    FAILED: 'bg-red-100 text-red-800',
    CANCELLED: 'bg-gray-100 text-gray-800',
  };

  return (
    <span className={`px-2 py-1 text-xs font-medium rounded-full ${styles[status] || 'bg-gray-100'}`}>
      {status === 'RUNNING' && <span className="inline-block w-2 h-2 bg-yellow-500 rounded-full mr-1 animate-pulse" />}
      {status}
    </span>
  );
}

function formatTime(date: string): string {
  const d = new Date(date);
  const now = new Date();
  const diff = now.getTime() - d.getTime();

  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return d.toLocaleDateString();
}

function getDuration(job: Job): string {
  if (!job.startedAt) return '-';

  const start = new Date(job.startedAt).getTime();
  const end = job.completedAt ? new Date(job.completedAt).getTime() : Date.now();
  const seconds = Math.floor((end - start) / 1000);

  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) return `${minutes}m ${remainingSeconds}s`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}
