import { useQuery } from '@tanstack/react-query';
import { Activity, Users, CheckCircle, XCircle, Clock } from 'lucide-react';

interface Stats {
  tenants: { total: number; active: number };
  jobs: { total: number; running: number; completed: number; failed: number };
}

export default function Dashboard() {
  const { data: stats, isLoading } = useQuery<Stats>({
    queryKey: ['dashboard-stats'],
    queryFn: async () => {
      // TODO: Add proper stats endpoint
      const [tenantsRes, jobsRes] = await Promise.all([
        fetch('/api/tenants'),
        fetch('/api/jobs'),
      ]);
      const tenants = await tenantsRes.json();
      const jobs = await jobsRes.json();

      return {
        tenants: {
          total: tenants.length,
          active: tenants.filter((t: any) => t.status === 'ACTIVE').length,
        },
        jobs: {
          total: jobs.length,
          running: jobs.filter((j: any) => j.status === 'RUNNING').length,
          completed: jobs.filter((j: any) => j.status === 'COMPLETED').length,
          failed: jobs.filter((j: any) => j.status === 'FAILED').length,
        },
      };
    },
  });

  if (isLoading) {
    return <div className="text-gray-500">Loading...</div>;
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-8">Dashboard</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard
          title="Total Tenants"
          value={stats?.tenants.total || 0}
          icon={<Users className="text-blue-500" />}
          subtitle={`${stats?.tenants.active || 0} active`}
        />
        <StatCard
          title="Running Jobs"
          value={stats?.jobs.running || 0}
          icon={<Activity className="text-yellow-500" />}
          subtitle="In progress"
        />
        <StatCard
          title="Completed"
          value={stats?.jobs.completed || 0}
          icon={<CheckCircle className="text-green-500" />}
          subtitle="Total successful"
        />
        <StatCard
          title="Failed"
          value={stats?.jobs.failed || 0}
          icon={<XCircle className="text-red-500" />}
          subtitle="Total failed"
        />
      </div>

      <div className="mt-8">
        <h2 className="text-xl font-semibold mb-4">Recent Activity</h2>
        <div className="bg-white rounded-lg shadow p-6">
          <p className="text-gray-500">No recent activity to display.</p>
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
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  subtitle: string;
}) {
  return (
    <div className="bg-white rounded-lg shadow p-6">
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
}
