import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, Users, CheckCircle, XCircle, Clock, ArrowRight, Database, LayoutDashboard, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { StatCardSkeleton, Skeleton } from '../components/Skeleton';

interface Tenant {
  id: string;
  name: string;
  status: string;
}

interface Job {
  id: string;
  type: string;
  status: string;
  createdAt: string;
  tenant: {
    name: string;
  };
}

interface Workspace {
  id: string;
  name: string;
  status: string;
}

interface WorkspaceRequest {
  id: string;
  workspaceName: string;
  status: string;
}

interface Stats {
  tenants: { total: number; active: number };
  jobs: { total: number; running: number; completed: number; failed: number };
  recentJobs: Job[];
  workspaces?: { total: number; active: number };
  pendingRequests?: number;
  sharedDatabases?: number;
}

export default function Dashboard() {
  const { isAdmin } = useAuth();

  const { data: stats, isLoading } = useQuery<Stats>({
    queryKey: ['dashboard-stats', isAdmin],
    queryFn: async () => {
      const fetches: Promise<any>[] = [
        api.get<Workspace[]>('/workspaces'),
        api.get<WorkspaceRequest[]>('/workspace-requests'),
      ];

      if (isAdmin) {
        fetches.push(
          api.get<Tenant[]>('/tenants'),
          api.get<Job[]>('/jobs'),
          api.get<any[]>('/shared-databases'),
        );
      }

      const results = await Promise.all(fetches);
      const workspaces = results[0] as Workspace[];
      const requests = results[1] as WorkspaceRequest[];

      const base: Stats = {
        tenants: { total: 0, active: 0 },
        jobs: { total: 0, running: 0, completed: 0, failed: 0 },
        recentJobs: [],
        workspaces: {
          total: workspaces.length,
          active: workspaces.filter((w) => w.status === 'ACTIVE').length,
        },
        pendingRequests: requests.filter((r) => r.status === 'PENDING').length,
      };

      if (isAdmin) {
        const tenants = results[2] as Tenant[];
        const jobs = results[3] as Job[];
        const dbs = results[4] as any[];
        base.tenants = {
          total: tenants.length,
          active: tenants.filter((t) => t.status === 'ACTIVE').length,
        };
        base.jobs = {
          total: jobs.length,
          running: jobs.filter((j) => j.status === 'RUNNING' || j.status === 'QUEUED').length,
          completed: jobs.filter((j) => j.status === 'COMPLETED').length,
          failed: jobs.filter((j) => j.status === 'FAILED').length,
        };
        base.recentJobs = jobs.slice(0, 5);
        base.sharedDatabases = dbs.length;
      }

      return base;
    },
    refetchInterval: 10000,
  });

  if (isLoading) {
    return (
      <div>
        <h1 className="text-2xl font-bold mb-8">Dashboard</h1>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
          <StatCardSkeleton />
        </div>
        <div className="mt-8">
          <Skeleton className="h-6 w-40 mb-4" />
          <div className="bg-white rounded-lg shadow p-4 space-y-4">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-8">Dashboard</h1>

      {/* Workspace Stats */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard
          title="My Workspaces"
          value={stats?.workspaces?.total || 0}
          icon={<LayoutDashboard className="text-blue-500" />}
          subtitle={`${stats?.workspaces?.active || 0} active`}
          linkTo="/my-workspaces"
        />
        <StatCard
          title="Pending Requests"
          value={stats?.pendingRequests || 0}
          icon={<Clock className="text-yellow-500" />}
          subtitle={isAdmin ? 'Awaiting review' : 'Awaiting approval'}
          linkTo={isAdmin ? '/workspace-requests' : '/my-workspaces'}
          highlight={(stats?.pendingRequests || 0) > 0}
        />
        {isAdmin && (
          <>
            <StatCard
              title="Shared Databases"
              value={stats?.sharedDatabases || 0}
              icon={<Database className="text-purple-500" />}
              subtitle="Registered"
              linkTo="/shared-databases"
            />
            <StatCard
              title="Total Tenants"
              value={stats?.tenants.total || 0}
              icon={<Users className="text-indigo-500" />}
              subtitle={`${stats?.tenants.active || 0} active`}
              linkTo="/tenants"
            />
          </>
        )}
      </div>

      {/* Admin Job Stats */}
      {isAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-6">
          <StatCard
            title="Running Jobs"
            value={stats?.jobs.running || 0}
            icon={<Activity className="text-yellow-500" />}
            subtitle="In progress"
            linkTo="/jobs"
            highlight={stats?.jobs.running ? true : false}
          />
          <StatCard
            title="Completed"
            value={stats?.jobs.completed || 0}
            icon={<CheckCircle className="text-green-500" />}
            subtitle="Total successful"
            linkTo="/jobs"
          />
          <StatCard
            title="Failed"
            value={stats?.jobs.failed || 0}
            icon={<XCircle className="text-red-500" />}
            subtitle="Total failed"
            linkTo="/jobs"
            highlight={stats?.jobs.failed ? true : false}
            highlightColor="red"
          />
        </div>
      )}

      {/* Recent Activity (admin only) */}
      {isAdmin && (
        <div className="mt-8">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold">Recent Activity</h2>
            <Link to="/jobs" className="text-blue-600 hover:text-blue-800 text-sm flex items-center gap-1">
              View all <ArrowRight size={16} />
            </Link>
          </div>
          <div className="bg-white rounded-lg shadow overflow-hidden">
            {stats?.recentJobs && stats.recentJobs.length > 0 ? (
              <div className="divide-y divide-gray-200">
                {stats.recentJobs.map((job) => (
                  <Link
                    key={job.id}
                    to="/jobs"
                    className="flex items-center justify-between p-4 hover:bg-gray-50 transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <JobStatusIcon status={job.status} />
                      <div>
                        <div className="font-medium">{job.tenant?.name || 'Platform'}</div>
                        <div className="text-sm text-gray-500 font-mono">{job.type}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <JobStatusBadge status={job.status} />
                      <span className="text-sm text-gray-400">{formatTime(job.createdAt)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-gray-500">
                <Clock size={48} className="mx-auto mb-4 opacity-20" />
                <p>No recent activity</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Actions */}
      <div className="mt-8">
        <h2 className="text-xl font-semibold mb-4">Quick Actions</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link
            to="/new-workspace"
            className="bg-white rounded-lg shadow p-6 hover:shadow-md transition-shadow flex items-center gap-4"
          >
            <div className="p-3 bg-blue-50 rounded-lg">
              <Plus className="text-blue-600" size={24} />
            </div>
            <div>
              <div className="font-medium">Request Workspace</div>
              <div className="text-sm text-gray-500">Request a new APEX workspace</div>
            </div>
          </Link>
          <Link
            to="/my-workspaces"
            className="bg-white rounded-lg shadow p-6 hover:shadow-md transition-shadow flex items-center gap-4"
          >
            <div className="p-3 bg-green-50 rounded-lg">
              <LayoutDashboard className="text-green-600" size={24} />
            </div>
            <div>
              <div className="font-medium">My Workspaces</div>
              <div className="text-sm text-gray-500">View your APEX workspaces</div>
            </div>
          </Link>
          {isAdmin ? (
            <Link
              to="/workspace-requests"
              className="bg-white rounded-lg shadow p-6 hover:shadow-md transition-shadow flex items-center gap-4"
            >
              <div className="p-3 bg-purple-50 rounded-lg">
                <Activity className="text-purple-600" size={24} />
              </div>
              <div>
                <div className="font-medium">Review Requests</div>
                <div className="text-sm text-gray-500">Approve workspace requests</div>
              </div>
            </Link>
          ) : (
            <div className="bg-white rounded-lg shadow p-6 flex items-center gap-4 opacity-50">
              <div className="p-3 bg-gray-50 rounded-lg">
                <Clock className="text-gray-400" size={24} />
              </div>
              <div>
                <div className="font-medium">Explore</div>
                <div className="text-sm text-gray-500">More features coming soon</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  icon,
  subtitle,
  linkTo,
  highlight,
  highlightColor = 'yellow',
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  subtitle: string;
  linkTo?: string;
  highlight?: boolean;
  highlightColor?: 'yellow' | 'red';
}) {
  const content = (
    <div className={`bg-white rounded-lg shadow p-6 ${highlight ? `ring-2 ring-${highlightColor}-400` : ''}`}>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-gray-500">{title}</p>
          <p className="text-3xl font-bold mt-1">{value}</p>
          <p className="text-sm text-gray-400 mt-1">{subtitle}</p>
        </div>
        <div className="p-3 bg-gray-50 rounded-full">{icon}</div>
      </div>
    </div>
  );

  if (linkTo) {
    return (
      <Link to={linkTo} className="hover:shadow-md transition-shadow rounded-lg">
        {content}
      </Link>
    );
  }

  return content;
}

function JobStatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'RUNNING':
    case 'QUEUED':
      return <Activity className="text-yellow-500 animate-pulse" size={20} />;
    case 'COMPLETED':
      return <CheckCircle className="text-green-500" size={20} />;
    case 'FAILED':
      return <XCircle className="text-red-500" size={20} />;
    default:
      return <Clock className="text-gray-400" size={20} />;
  }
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
