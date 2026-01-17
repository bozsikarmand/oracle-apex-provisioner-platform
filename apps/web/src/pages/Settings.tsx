import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { User, Lock, Shield, Server, Mail, Database, CheckCircle, XCircle, Sun, Moon, Monitor, Globe } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { useTheme } from '../lib/theme';
import { useI18n, useTranslation } from '../lib/i18n';

interface HealthStatus {
  status: string;
  timestamp: string;
  services: {
    database: string;
    email: string;
  };
}

export default function Settings() {
  const { user } = useAuth();
  const t = useTranslation();

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-bold mb-8">{t('settings.title')}</h1>

      <div className="space-y-6">
        <ProfileSection />
        <AppearanceSection />
        <LanguageSection />
        <PasswordSection />
        {user?.role === 'ADMIN' && <SystemStatusSection />}
      </div>
    </div>
  );
}

function ProfileSection() {
  const { user } = useAuth();

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="px-6 py-4 border-b flex items-center gap-3">
        <User className="text-gray-400" size={20} />
        <h2 className="font-semibold">Profile</h2>
      </div>
      <div className="p-6 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-gray-500">Name</label>
            <div className="font-medium">{user?.name}</div>
          </div>
          <div>
            <label className="block text-sm text-gray-500">Email</label>
            <div className="font-medium">{user?.email}</div>
          </div>
          <div>
            <label className="block text-sm text-gray-500">Role</label>
            <div className="flex items-center gap-2">
              <Shield size={16} className="text-blue-500" />
              <span className="font-medium">{formatRole(user?.role)}</span>
            </div>
          </div>
          {user?.tenantName && (
            <div>
              <label className="block text-sm text-gray-500">Tenant</label>
              <div className="font-medium">{user.tenantName}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  const t = useTranslation();

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="px-6 py-4 border-b flex items-center gap-3">
        <Sun className="text-gray-400" size={20} />
        <h2 className="font-semibold">{t('settings.appearance')}</h2>
      </div>
      <div className="p-6">
        <label className="block text-sm font-medium text-gray-700 mb-3">
          {t('settings.theme')}
        </label>
        <div className="flex gap-3">
          <button
            onClick={() => setTheme('light')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-colors ${
              theme === 'light'
                ? 'border-blue-500 bg-blue-50 text-blue-700'
                : 'border-gray-200 hover:bg-gray-50'
            }`}
          >
            <Sun size={18} />
            {t('settings.themeLight')}
          </button>
          <button
            onClick={() => setTheme('dark')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-colors ${
              theme === 'dark'
                ? 'border-blue-500 bg-blue-50 text-blue-700'
                : 'border-gray-200 hover:bg-gray-50'
            }`}
          >
            <Moon size={18} />
            {t('settings.themeDark')}
          </button>
          <button
            onClick={() => setTheme('system')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-colors ${
              theme === 'system'
                ? 'border-blue-500 bg-blue-50 text-blue-700'
                : 'border-gray-200 hover:bg-gray-50'
            }`}
          >
            <Monitor size={18} />
            {t('settings.themeSystem')}
          </button>
        </div>
      </div>
    </div>
  );
}

function LanguageSection() {
  const { language, setLanguage, availableLanguages } = useI18n();
  const t = useTranslation();

  const languageLabels: Record<string, string> = {
    en: 'English',
    hu: 'Magyar',
  };

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="px-6 py-4 border-b flex items-center gap-3">
        <Globe className="text-gray-400" size={20} />
        <h2 className="font-semibold">{t('settings.language')}</h2>
      </div>
      <div className="p-6">
        <label className="block text-sm font-medium text-gray-700 mb-3">
          {t('settings.selectLanguage')}
        </label>
        <div className="flex gap-3">
          {availableLanguages.map((lang) => (
            <button
              key={lang}
              onClick={() => setLanguage(lang)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-colors ${
                language === lang
                  ? 'border-blue-500 bg-blue-50 text-blue-700'
                  : 'border-gray-200 hover:bg-gray-50'
              }`}
            >
              {languageLabels[lang] || lang}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function PasswordSection() {
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');

  const changeMutation = useMutation({
    mutationFn: (data: { currentPassword: string; newPassword: string }) =>
      api.post('/auth/change-password', data),
    onSuccess: () => {
      setError('');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password changed successfully');
    },
    onError: (err: Error) => {
      setError(err.message);
      toast.error(err.message || 'Failed to change password');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (newPassword !== confirmPassword) {
      setError('New passwords do not match');
      return;
    }

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters');
      return;
    }

    changeMutation.mutate({ currentPassword, newPassword });
  };

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="px-6 py-4 border-b flex items-center gap-3">
        <Lock className="text-gray-400" size={20} />
        <h2 className="font-semibold">Change Password</h2>
      </div>
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Current Password
          </label>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            New Password
          </label>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            minLength={8}
            className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Confirm New Password
          </label>
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>

        {error && (
          <div className="p-3 bg-red-50 text-red-700 rounded-lg text-sm">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={changeMutation.isPending}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
        >
          {changeMutation.isPending ? 'Changing...' : 'Change Password'}
        </button>
      </form>
    </div>
  );
}

function SystemStatusSection() {
  const { data: health, isLoading } = useQuery<HealthStatus>({
    queryKey: ['health'],
    queryFn: () => api.get('/health'),
    refetchInterval: 30000,
  });

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="px-6 py-4 border-b flex items-center gap-3">
        <Server className="text-gray-400" size={20} />
        <h2 className="font-semibold">System Status</h2>
      </div>
      <div className="p-6">
        {isLoading ? (
          <div className="text-gray-500">Loading...</div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database size={18} className="text-gray-500" />
                <span>Database</span>
              </div>
              <StatusBadge status={health?.services.database || 'unknown'} />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Mail size={18} className="text-gray-500" />
                <span>Email Notifications</span>
              </div>
              <StatusBadge status={health?.services.email || 'unknown'} />
            </div>
            {health?.services.email === 'disabled' && (
              <div className="text-sm text-gray-500 bg-gray-50 p-3 rounded-lg">
                Email notifications are disabled. Set SMTP_HOST environment variable to enable.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const isGood = status === 'connected' || status === 'configured';

  return (
    <span
      className={`flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-full ${
        isGood ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'
      }`}
    >
      {isGood ? <CheckCircle size={12} /> : <XCircle size={12} />}
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}

function formatRole(role?: string): string {
  switch (role) {
    case 'ADMIN':
      return 'Platform Admin';
    case 'TENANT_ADMIN':
      return 'Tenant Admin';
    case 'TENANT_USER':
      return 'Tenant User';
    default:
      return role || 'Unknown';
  }
}
