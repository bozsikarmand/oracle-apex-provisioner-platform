import { Routes, Route, Link } from 'react-router-dom';
import { Home, Users, Briefcase, Settings } from 'lucide-react';
import Dashboard from './pages/Dashboard';
import Tenants from './pages/Tenants';
import Jobs from './pages/Jobs';

function App() {
  return (
    <div className="min-h-screen flex">
      {/* Sidebar */}
      <aside className="w-64 bg-gray-900 text-white">
        <div className="p-4">
          <h1 className="text-xl font-bold">APEX Provisioner</h1>
        </div>
        <nav className="mt-4">
          <NavLink to="/" icon={<Home size={20} />} label="Dashboard" />
          <NavLink to="/tenants" icon={<Users size={20} />} label="Tenants" />
          <NavLink to="/jobs" icon={<Briefcase size={20} />} label="Jobs" />
          <NavLink to="/settings" icon={<Settings size={20} />} label="Settings" />
        </nav>
      </aside>

      {/* Main content */}
      <main className="flex-1 p-8">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/tenants" element={<Tenants />} />
          <Route path="/jobs" element={<Jobs />} />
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

export default App;
