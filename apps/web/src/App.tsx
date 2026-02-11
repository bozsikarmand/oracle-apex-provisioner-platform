import { Routes, Route, Link, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Home, Users, Briefcase, Settings as SettingsIcon, Server, LogOut, UserCircle, UserCog, FileText, Activity, Rocket, Loader2, Database, ClipboardList, LayoutDashboard, Plus } from 'lucide-react';
import { useAuth } from './lib/auth';
import { api } from './lib/api';
import Dashboard from './pages/Dashboard';
import Tenants from './pages/Tenants';
import Jobs from './pages/Jobs';
import SettingsPage from './pages/Settings';
import Resources from './pages/Resources';
import UsersPage from './pages/Users';
import AuditLog from './pages/AuditLog';
import Monitoring from './pages/Monitoring';
import ApexDeployment from './pages/ApexDeployment';
import SharedDatabases from './pages/SharedDatabases';
import WorkspaceRequests from './pages/WorkspaceRequests';
import WorkspaceOrder from './pages/WorkspaceOrder';
import MyWorkspaces from './pages/MyWorkspaces';
import Login from './pages/Login';
import Setup from './pages/Setup';

interface SetupStatus {
  isComplete: boolean;
}

function App() {
  const { isAuthenticated, isAdmin, isLoading: authLoading } = useAuth();

  // Check setup status
  const { data: setupStatus, isLoading: setupLoading } = useQuery<SetupStatus>({
    queryKey: ['setup-status'],
    queryFn: async () => {
      const response = await api.get<SetupStatus>('/setup/status');
      return response;
    },
    retry: false,
    staleTime: 60000, // 1 minute
  });

  // Show loading while checking setup and auth
  if (authLoading || setupLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <div className="flex items-center gap-3 text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading...</span>
        </div>
      </div>
    );
  }

  // Show setup wizard if setup is not complete
  if (setupStatus && !setupStatus.isComplete) {
    return (
      <Routes>
        <Route path="/setup" element={<Setup />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    );
  }

  // Show login if not authenticated
  if (!isAuthenticated) {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <div className="min-h-screen flex">
      {/* Sidebar */}
      <aside className="w-64 bg-gray-900 text-white flex flex-col">
        <div className="p-4">
          <h1 className="text-xl font-bold">APEX Provisioner</h1>
        </div>
        <nav className="mt-4 flex-1">
          <NavLink to="/" icon={<Home size={20} />} label="Dashboard" />
          <NavLink to="/my-workspaces" icon={<LayoutDashboard size={20} />} label="My Workspaces" />
          {isAdmin && (
            <>
              <div className="px-4 pt-4 pb-1 text-xs font-semibold text-gray-500 uppercase">Admin</div>
              <NavLink to="/shared-databases" icon={<Database size={20} />} label="Shared Databases" />
              <NavLink to="/workspace-requests" icon={<ClipboardList size={20} />} label="Requests" />
              <NavLink to="/tenants" icon={<Users size={20} />} label="Tenants" />
              <NavLink to="/apex" icon={<Rocket size={20} />} label="APEX Deploy" />
              <NavLink to="/jobs" icon={<Briefcase size={20} />} label="Jobs" />
              <NavLink to="/resources" icon={<Server size={20} />} label="Resources" />
              <NavLink to="/users" icon={<UserCog size={20} />} label="Users" />
              <NavLink to="/audit" icon={<FileText size={20} />} label="Audit Log" />
              <NavLink to="/monitoring" icon={<Activity size={20} />} label="Monitoring" />
              <NavLink to="/settings" icon={<SettingsIcon size={20} />} label="Settings" />
            </>
          )}
        </nav>
        <UserMenu />
      </aside>

      {/* Main content */}
      <main className="flex-1 p-8 bg-gray-50">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/my-workspaces" element={<MyWorkspaces />} />
          <Route path="/new-workspace" element={<WorkspaceOrder />} />
          <Route path="/shared-databases" element={<SharedDatabases />} />
          <Route path="/workspace-requests" element={<WorkspaceRequests />} />
          <Route path="/tenants" element={<Tenants />} />
          <Route path="/apex" element={<ApexDeployment />} />
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/resources" element={<Resources />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/audit" element={<AuditLog />} />
          <Route path="/monitoring" element={<Monitoring />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function NavLink({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 px-4 py-3 text-gray-300 hover:bg-gray-800 hover:text-white transition-colors"
    >
      {icon}
      <span>{label}</span>
    </Link>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();

  return (
    <div className="border-t border-gray-800 p-4">
      <div className="flex items-center gap-3 mb-3">
        <UserCircle size={24} className="text-gray-400" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium truncate">{user?.name}</div>
          <div className="text-xs text-gray-400 truncate">{user?.email}</div>
        </div>
      </div>
      <button
        onClick={logout}
        className="flex items-center gap-2 w-full px-3 py-2 text-sm text-gray-300 hover:bg-gray-800 hover:text-white rounded transition-colors"
      >
        <LogOut size={16} />
        Sign out
      </button>
    </div>
  );
}

export default App;
