import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, Users, CheckCircle, XCircle, Clock, ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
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

interface Stats {
  tenants: { total: number; active: number };
  jobs: { total: number; running: number; completed: number; failed: number };
  recentJobs: Job[];
}

export default function Dashboard() {
  const { data: stats, isLoading } = useQuery<Stats>({
    queryKey: ['dashboard-stats'],
    queryFn: async () => {
      const [tenants, jobs] = await Promise.all([
        api.get<Tenant[]>('/tenants'),
        api.get<Job[]>('/jobs'),
      ]);

      return {
        tenants: {
          total: tenants.length,
          active: tenants.filter((t) => t.status === 'ACTIVE').length,
        },
        jobs: {
          total: jobs.length,
          running: jobs.filter((j) => j.status === 'RUNNING' || j.status === 'QUEUED').length,
          completed: jobs.filter((j) => j.status === 'COMPLETED').length,
          failed: jobs.filter((j) => j.status === 'FAILED').length,
        },
        recentJobs: jobs.slice(0, 5),
      };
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

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard
          title="Total Tenants"
          value={stats?.tenants.total || 0}
          icon={<Users className="text-blue-500" />}
          subtitle={`${stats?.tenants.active || 0} active`}
          linkTo="/tenants"
        />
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

      {/* Recent Activity */}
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
                      <div className="font-medium">{job.tenant.name}</div>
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
              <Link to="/tenants" className="text-blue-600 hover:underline text-sm mt-2 inline-block">
                Create a tenant to get started
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="mt-8">
        <h2 className="text-xl font-semibold mb-4">Quick Actions</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link
            to="/tenants"
            className="bg-white rounded-lg shadow p-6 hover:shadow-md transition-shadow flex items-center gap-4"
          >
            <div className="p-3 bg-blue-50 rounded-lg">
              <Users className="text-blue-600" size={24} />
            </div>
            <div>
              <div className="font-medium">Create Tenant</div>
              <div className="text-sm text-gray-500">Add a new APEX environment</div>
            </div>
          </Link>
          <Link
            to="/jobs"
            className="bg-white rounded-lg shadow p-6 hover:shadow-md transition-shadow flex items-center gap-4"
          >
            <div className="p-3 bg-green-50 rounded-lg">
              <Activity className="text-green-600" size={24} />
            </div>
            <div>
              <div className="font-medium">View Jobs</div>
              <div className="text-sm text-gray-500">Monitor provisioning progress</div>
            </div>
          </Link>
          <div className="bg-white rounded-lg shadow p-6 flex items-center gap-4 opacity-50">
            <div className="p-3 bg-gray-50 rounded-lg">
              <Clock className="text-gray-400" size={24} />
            </div>
            <div>
              <div className="font-medium">Settings</div>
              <div className="text-sm text-gray-500">Coming soon</div>
            </div>
          </div>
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
