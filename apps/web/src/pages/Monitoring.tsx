import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Database,
  Mail,
  Server,
  Clock,
  Users,
  Briefcase,
  HardDrive,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  XCircle,
  Layers,
} from 'lucide-react';
import { api } from '../lib/api';
import { Skeleton } from '../components/Skeleton';

interface Metrics {
  status: string;
  timestamp: string;
  uptime: number;
  memory: {
    used: number;
    total: number;
    rss: number;
  };
  services: {
    database: {
      status: string;
      latencyMs: number;
    };
    email: {
      status: string;
    };
    queue: {
      status: string;
      waiting: number;
      active: number;
      completed: number;
      failed: number;
      delayed: number;
    };
  };
  stats: {
    tenants: {
      total: number;
      byStatus: Record<string, number>;
    };
    jobs: {
      total: number;
      byStatus: Record<string, number>;
      last24h: {
        completed: number;
        avgDurationMs: number;
        byType: Record<string, { count: number; avgDuration: number }>;
      };
    };
    users: {
      active: number;
    };
    resources: {
      total: number;
      byStatus: Record<string, number>;
    };
  };
  responseTimeMs: number;
}

export default function Monitoring() {
  const {
    data: metrics,
    isLoading,
    refetch,
    isFetching,
  } = useQuery<Metrics>({
    queryKey: ['metrics'],
    queryFn: () => api.get('/health/metrics'),
    refetchInterval: 30000,
  });

  if (isLoading) {
    return (
      <div>
        <h1 className="text-2xl font-bold mb-8">Monitoring</h1>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-white rounded-lg shadow p-4">
              <Skeleton className="h-4 w-20 mb-2" />
              <Skeleton className="h-8 w-16" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold">Monitoring</h1>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="flex items-center gap-2 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 disabled:opacity-50"
        >
          <RefreshCw size={18} className={isFetching ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* System Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatusCard
          icon={<Server size={20} />}
          title="System Status"
          value={metrics?.status || 'unknown'}
          status={metrics?.status === 'healthy' ? 'success' : 'error'}
          subtitle={`Response: ${metrics?.responseTimeMs}ms`}
        />
        <StatusCard
          icon={<Clock size={20} />}
          title="Uptime"
          value={formatUptime(metrics?.uptime || 0)}
          status="neutral"
        />
        <StatusCard
          icon={<HardDrive size={20} />}
          title="Memory Usage"
          value={`${metrics?.memory.used}MB`}
          status={
            metrics?.memory.used && metrics.memory.total
              ? metrics.memory.used / metrics.memory.total > 0.8
                ? 'warning'
                : 'success'
              : 'neutral'
          }
          subtitle={`of ${metrics?.memory.total}MB`}
        />
        <StatusCard
          icon={<Activity size={20} />}
          title="Active Jobs"
          value={String(metrics?.services.queue.active || 0)}
          status={metrics?.services.queue.active ? 'warning' : 'success'}
          subtitle={`${metrics?.services.queue.waiting || 0} waiting`}
        />
      </div>

      {/* Services */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-white rounded-lg shadow">
          <div className="px-6 py-4 border-b">
            <h2 className="font-semibold">Services</h2>
          </div>
          <div className="p-6 space-y-4">
            <ServiceRow
              icon={<Database size={18} />}
              name="Database"
              status={metrics?.services.database.status || 'unknown'}
              detail={`${metrics?.services.database.latencyMs}ms latency`}
            />
            <ServiceRow
              icon={<Mail size={18} />}
              name="Email"
              status={metrics?.services.email.status || 'unknown'}
            />
            <ServiceRow
              icon={<Layers size={18} />}
              name="Job Queue"
              status={metrics?.services.queue.status || 'unknown'}
              detail={`${metrics?.services.queue.completed || 0} completed`}
            />
          </div>
        </div>

        <div className="bg-white rounded-lg shadow">
          <div className="px-6 py-4 border-b">
            <h2 className="font-semibold">Queue Statistics</h2>
          </div>
          <div className="p-6">
            <div className="grid grid-cols-2 gap-4">
              <QueueStat label="Waiting" value={metrics?.services.queue.waiting || 0} color="blue" />
              <QueueStat label="Active" value={metrics?.services.queue.active || 0} color="yellow" />
              <QueueStat label="Completed" value={metrics?.services.queue.completed || 0} color="green" />
              <QueueStat label="Failed" value={metrics?.services.queue.failed || 0} color="red" />
            </div>
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatsCard
          icon={<Users size={20} />}
          title="Tenants"
          total={metrics?.stats.tenants.total || 0}
          breakdown={metrics?.stats.tenants.byStatus || {}}
        />
        <StatsCard
          icon={<Briefcase size={20} />}
          title="Jobs"
          total={metrics?.stats.jobs.total || 0}
          breakdown={metrics?.stats.jobs.byStatus || {}}
        />
        <StatsCard
          icon={<Users size={20} />}
          title="Active Users"
          total={metrics?.stats.users.active || 0}
        />
        <StatsCard
          icon={<Server size={20} />}
          title="Resources"
          total={metrics?.stats.resources.total || 0}
          breakdown={metrics?.stats.resources.byStatus || {}}
        />
      </div>

      {/* Job Performance */}
      <div className="bg-white rounded-lg shadow">
        <div className="px-6 py-4 border-b">
          <h2 className="font-semibold">Job Performance (Last 24 Hours)</h2>
        </div>
        <div className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
            <div className="text-center">
              <div className="text-3xl font-bold text-green-600">
                {metrics?.stats.jobs.last24h.completed || 0}
              </div>
              <div className="text-sm text-gray-500">Completed Jobs</div>
            </div>
            <div className="text-center">
              <div className="text-3xl font-bold text-blue-600">
                {formatDuration(metrics?.stats.jobs.last24h.avgDurationMs || 0)}
              </div>
              <div className="text-sm text-gray-500">Avg Duration</div>
            </div>
            <div className="text-center">
              <div className="text-3xl font-bold text-gray-600">
                {Object.keys(metrics?.stats.jobs.last24h.byType || {}).length}
              </div>
              <div className="text-sm text-gray-500">Job Types</div>
            </div>
          </div>

          {metrics?.stats.jobs.last24h.byType &&
            Object.keys(metrics.stats.jobs.last24h.byType).length > 0 && (
              <div className="border-t pt-4">
                <h3 className="text-sm font-medium text-gray-700 mb-3">By Job Type</h3>
                <div className="space-y-2">
                  {Object.entries(metrics.stats.jobs.last24h.byType).map(([type, data]) => (
                    <div key={type} className="flex items-center justify-between text-sm">
                      <span className="font-mono">{type}</span>
                      <div className="flex items-center gap-4">
                        <span className="text-gray-500">{data.count} jobs</span>
                        <span className="text-gray-700">
                          avg {formatDuration(data.avgDuration)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {(!metrics?.stats.jobs.last24h.byType ||
            Object.keys(metrics.stats.jobs.last24h.byType).length === 0) && (
            <div className="text-center text-gray-500 py-4">
              No completed jobs in the last 24 hours
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatusCard({
  icon,
  title,
  value,
  status,
  subtitle,
}: {
  icon: React.ReactNode;
  title: string;
  value: string;
  status: 'success' | 'warning' | 'error' | 'neutral';
  subtitle?: string;
}) {
  const statusColors = {
    success: 'text-green-600',
    warning: 'text-yellow-600',
    error: 'text-red-600',
    neutral: 'text-gray-600',
  };

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex items-center gap-2 text-gray-500 mb-2">
        {icon}
        <span className="text-sm">{title}</span>
      </div>
      <div className={`text-2xl font-bold ${statusColors[status]}`}>{value}</div>
      {subtitle && <div className="text-xs text-gray-400 mt-1">{subtitle}</div>}
    </div>
  );
}

function ServiceRow({
  icon,
  name,
  status,
  detail,
}: {
  icon: React.ReactNode;
  name: string;
  status: string;
  detail?: string;
}) {
  const isGood = status === 'connected' || status === 'configured';
  const isDisabled = status === 'disabled';

  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <span className="text-gray-500">{icon}</span>
        <span>{name}</span>
      </div>
      <div className="flex items-center gap-2">
        {detail && <span className="text-sm text-gray-500">{detail}</span>}
        <span
          className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full ${
            isGood
              ? 'bg-green-100 text-green-800'
              : isDisabled
                ? 'bg-gray-100 text-gray-600'
                : 'bg-red-100 text-red-800'
          }`}
        >
          {isGood ? (
            <CheckCircle size={12} />
          ) : isDisabled ? (
            <AlertCircle size={12} />
          ) : (
            <XCircle size={12} />
          )}
          {status}
        </span>
      </div>
    </div>
  );
}

function QueueStat({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: 'blue' | 'yellow' | 'green' | 'red';
}) {
  const colors = {
    blue: 'bg-blue-100 text-blue-800',
    yellow: 'bg-yellow-100 text-yellow-800',
    green: 'bg-green-100 text-green-800',
    red: 'bg-red-100 text-red-800',
  };

  return (
    <div className={`p-3 rounded-lg ${colors[color]}`}>
      <div className="text-2xl font-bold">{value}</div>
      <div className="text-sm opacity-75">{label}</div>
    </div>
  );
}

function StatsCard({
  icon,
  title,
  total,
  breakdown,
}: {
  icon: React.ReactNode;
  title: string;
  total: number;
  breakdown?: Record<string, number>;
}) {
  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex items-center gap-2 text-gray-500 mb-2">
        {icon}
        <span className="text-sm">{title}</span>
      </div>
      <div className="text-2xl font-bold">{total}</div>
      {breakdown && Object.keys(breakdown).length > 0 && (
        <div className="mt-2 space-y-1">
          {Object.entries(breakdown).map(([status, count]) => (
            <div key={status} className="flex justify-between text-xs">
              <span className="text-gray-500">{status}</span>
              <span>{count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}
