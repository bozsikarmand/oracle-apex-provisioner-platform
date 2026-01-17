import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Edit2, Key, UserCheck, UserX, X } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import { useAuth } from '../lib/auth';
import { TableRowSkeleton } from '../components/Skeleton';

interface User {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'TENANT_ADMIN' | 'TENANT_USER';
  tenantId: string | null;
  tenant?: { name: string } | null;
  isActive: boolean;
  createdAt: string;
}

interface Tenant {
  id: string;
  name: string;
  status: string;
}

type UserFormData = {
  email: string;
  password?: string;
  name: string;
  role: User['role'];
  tenantId: string | null;
};

export default function Users() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { user: currentUser } = useAuth();
  const [showForm, setShowForm] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [resetPasswordUser, setResetPasswordUser] = useState<User | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const { data: users, isLoading } = useQuery<User[]>({
    queryKey: ['users'],
    queryFn: () => api.get('/users'),
  });

  const { data: tenants } = useQuery<Tenant[]>({
    queryKey: ['tenants'],
    queryFn: () => api.get('/tenants'),
  });

  const createMutation = useMutation({
    mutationFn: (data: UserFormData & { password: string }) => api.post<User>('/users', data),
    onSuccess: (user) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setShowForm(false);
      toast.success(`User "${user.name}" created successfully`);
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to create user');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<UserFormData> }) =>
      api.patch<User>(`/users/${id}`, data),
    onSuccess: (user) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setEditingUser(null);
      toast.success(`User "${user.name}" updated successfully`);
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to update user');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (userId: string) => api.delete(`/users/${userId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      toast.success('User deleted successfully');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to delete user');
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({ userId, newPassword }: { userId: string; newPassword: string }) =>
      api.post(`/users/${userId}/reset-password`, { newPassword }),
    onSuccess: () => {
      setResetPasswordUser(null);
      toast.success('Password reset successfully');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to reset password');
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ userId, isActive }: { userId: string; isActive: boolean }) =>
      api.patch(`/users/${userId}`, { isActive }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      toast.success('User status updated');
    },
    onError: (error: Error) => {
      toast.error(error.message || 'Failed to update user status');
    },
  });

  const validateForm = (data: UserFormData, isNew: boolean): Record<string, string> => {
    const errors: Record<string, string> = {};

    if (!data.name?.trim()) {
      errors.name = 'Name is required';
    }

    if (!data.email?.trim()) {
      errors.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      errors.email = 'Please enter a valid email address';
    }

    if (isNew && !(data as UserFormData & { password?: string }).password) {
      errors.password = 'Password is required';
    } else if (isNew && (data as UserFormData & { password?: string }).password!.length < 8) {
      errors.password = 'Password must be at least 8 characters';
    }

    if (data.role !== 'ADMIN' && !data.tenantId) {
      errors.tenantId = 'Tenant is required for non-admin users';
    }

    return errors;
  };

  const handleCreate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const data: UserFormData & { password: string } = {
      email: formData.get('email') as string,
      password: formData.get('password') as string,
      name: formData.get('name') as string,
      role: formData.get('role') as User['role'],
      tenantId: formData.get('tenantId') as string || null,
    };

    const errors = validateForm(data, true);
    setFormErrors(errors);

    if (Object.keys(errors).length > 0) return;

    createMutation.mutate(data);
  };

  const handleUpdate = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingUser) return;

    const formData = new FormData(e.currentTarget);
    const data: Partial<UserFormData> = {
      email: formData.get('email') as string,
      name: formData.get('name') as string,
      role: formData.get('role') as User['role'],
      tenantId: formData.get('tenantId') as string || null,
    };

    const errors = validateForm(data as UserFormData, false);
    setFormErrors(errors);

    if (Object.keys(errors).length > 0) return;

    updateMutation.mutate({ id: editingUser.id, data });
  };

  const handleResetPassword = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!resetPasswordUser) return;

    const formData = new FormData(e.currentTarget);
    const newPassword = formData.get('newPassword') as string;
    const confirmPassword = formData.get('confirmPassword') as string;

    if (newPassword.length < 8) {
      setFormErrors({ newPassword: 'Password must be at least 8 characters' });
      return;
    }

    if (newPassword !== confirmPassword) {
      setFormErrors({ confirmPassword: 'Passwords do not match' });
      return;
    }

    resetPasswordMutation.mutate({ userId: resetPasswordUser.id, newPassword });
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold">Users</h1>
        <button
          onClick={() => {
            setShowForm(true);
            setFormErrors({});
          }}
          className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700"
        >
          <Plus size={20} />
          New User
        </button>
      </div>

      {/* Create User Form */}
      {showForm && (
        <UserForm
          title="Create User"
          tenants={tenants || []}
          errors={formErrors}
          isLoading={createMutation.isPending}
          onSubmit={handleCreate}
          onCancel={() => {
            setShowForm(false);
            setFormErrors({});
          }}
          onFieldChange={(field) => formErrors[field] && setFormErrors((e) => ({ ...e, [field]: '' }))}
          showPassword
        />
      )}

      {/* Edit User Form */}
      {editingUser && (
        <UserForm
          title={`Edit User: ${editingUser.name}`}
          tenants={tenants || []}
          errors={formErrors}
          isLoading={updateMutation.isPending}
          onSubmit={handleUpdate}
          onCancel={() => {
            setEditingUser(null);
            setFormErrors({});
          }}
          onFieldChange={(field) => formErrors[field] && setFormErrors((e) => ({ ...e, [field]: '' }))}
          defaultValues={editingUser}
        />
      )}

      {/* Reset Password Dialog */}
      {resetPasswordUser && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold">Reset Password: {resetPasswordUser.name}</h2>
              <button onClick={() => setResetPasswordUser(null)} className="text-gray-400 hover:text-gray-600">
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">New Password</label>
                <input
                  name="newPassword"
                  type="password"
                  required
                  minLength={8}
                  className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                    formErrors.newPassword
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
                  }`}
                />
                {formErrors.newPassword && (
                  <p className="mt-1 text-sm text-red-600">{formErrors.newPassword}</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Confirm Password</label>
                <input
                  name="confirmPassword"
                  type="password"
                  required
                  className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                    formErrors.confirmPassword
                      ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
                  }`}
                />
                {formErrors.confirmPassword && (
                  <p className="mt-1 text-sm text-red-600">{formErrors.confirmPassword}</p>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={resetPasswordMutation.isPending}
                  className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  {resetPasswordMutation.isPending ? 'Resetting...' : 'Reset Password'}
                </button>
                <button
                  type="button"
                  onClick={() => setResetPasswordUser(null)}
                  className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Users Table */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">User</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Role</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tenant</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Created</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {isLoading && (
              <>
                <TableRowSkeleton columns={6} />
                <TableRowSkeleton columns={6} />
                <TableRowSkeleton columns={6} />
              </>
            )}
            {users?.map((user) => (
              <tr key={user.id} className={!user.isActive ? 'bg-gray-50 opacity-60' : ''}>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="font-medium">{user.name}</div>
                  <div className="text-sm text-gray-500">{user.email}</div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <RoleBadge role={user.role} />
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-gray-500">
                  {user.tenant?.name || '-'}
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span
                    className={`px-2 py-1 text-xs font-medium rounded-full ${
                      user.isActive ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'
                    }`}
                  >
                    {user.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                  {new Date(user.createdAt).toLocaleDateString()}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-right">
                  <button
                    onClick={() => {
                      setEditingUser(user);
                      setFormErrors({});
                    }}
                    className="text-blue-600 hover:text-blue-800 mr-2"
                    title="Edit"
                  >
                    <Edit2 size={18} />
                  </button>
                  <button
                    onClick={() => {
                      setResetPasswordUser(user);
                      setFormErrors({});
                    }}
                    className="text-yellow-600 hover:text-yellow-800 mr-2"
                    title="Reset Password"
                  >
                    <Key size={18} />
                  </button>
                  <button
                    onClick={() =>
                      toggleActiveMutation.mutate({ userId: user.id, isActive: !user.isActive })
                    }
                    className={`mr-2 ${
                      user.isActive
                        ? 'text-orange-600 hover:text-orange-800'
                        : 'text-green-600 hover:text-green-800'
                    }`}
                    title={user.isActive ? 'Deactivate' : 'Activate'}
                    disabled={user.id === currentUser?.id}
                  >
                    {user.isActive ? <UserX size={18} /> : <UserCheck size={18} />}
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`Delete user "${user.name}"?`)) {
                        deleteMutation.mutate(user.id);
                      }
                    }}
                    className="text-red-600 hover:text-red-800 disabled:opacity-30"
                    title="Delete"
                    disabled={user.id === currentUser?.id}
                  >
                    <Trash2 size={18} />
                  </button>
                </td>
              </tr>
            ))}
            {!isLoading && (!users || users.length === 0) && (
              <tr>
                <td colSpan={6} className="px-6 py-8 text-center text-gray-500">
                  No users yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function UserForm({
  title,
  tenants,
  errors,
  isLoading,
  onSubmit,
  onCancel,
  onFieldChange,
  defaultValues,
  showPassword,
}: {
  title: string;
  tenants: Tenant[];
  errors: Record<string, string>;
  isLoading: boolean;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  onFieldChange: (field: string) => void;
  defaultValues?: User;
  showPassword?: boolean;
}) {
  const [selectedRole, setSelectedRole] = useState<User['role']>(defaultValues?.role || 'TENANT_USER');

  return (
    <div className="bg-white rounded-lg shadow p-6 mb-6">
      <h2 className="text-lg font-semibold mb-4">{title}</h2>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700">
              Name <span className="text-red-500">*</span>
            </label>
            <input
              name="name"
              type="text"
              defaultValue={defaultValues?.name}
              className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                errors.name
                  ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                  : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
              }`}
              placeholder="Full name"
              onChange={() => onFieldChange('name')}
            />
            {errors.name && <p className="mt-1 text-sm text-red-600">{errors.name}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">
              Email <span className="text-red-500">*</span>
            </label>
            <input
              name="email"
              type="email"
              defaultValue={defaultValues?.email}
              className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                errors.email
                  ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                  : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
              }`}
              placeholder="user@example.com"
              onChange={() => onFieldChange('email')}
            />
            {errors.email && <p className="mt-1 text-sm text-red-600">{errors.email}</p>}
          </div>
          {showPassword && (
            <div>
              <label className="block text-sm font-medium text-gray-700">
                Password <span className="text-red-500">*</span>
              </label>
              <input
                name="password"
                type="password"
                className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                  errors.password
                    ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                    : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
                }`}
                placeholder="Minimum 8 characters"
                onChange={() => onFieldChange('password')}
              />
              {errors.password && <p className="mt-1 text-sm text-red-600">{errors.password}</p>}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700">Role</label>
            <select
              name="role"
              defaultValue={defaultValues?.role || 'TENANT_USER'}
              onChange={(e) => setSelectedRole(e.target.value as User['role'])}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
            >
              <option value="ADMIN">Platform Admin</option>
              <option value="TENANT_ADMIN">Tenant Admin</option>
              <option value="TENANT_USER">Tenant User</option>
            </select>
          </div>
          {selectedRole !== 'ADMIN' && (
            <div>
              <label className="block text-sm font-medium text-gray-700">
                Tenant <span className="text-red-500">*</span>
              </label>
              <select
                name="tenantId"
                defaultValue={defaultValues?.tenantId || ''}
                className={`mt-1 block w-full rounded-md shadow-sm focus:ring-2 ${
                  errors.tenantId
                    ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
                    : 'border-gray-300 focus:border-blue-500 focus:ring-blue-500'
                }`}
                onChange={() => onFieldChange('tenantId')}
              >
                <option value="">Select a tenant...</option>
                {tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.name}
                  </option>
                ))}
              </select>
              {errors.tenantId && <p className="mt-1 text-sm text-red-600">{errors.tenantId}</p>}
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={isLoading}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {isLoading ? 'Saving...' : defaultValues ? 'Update' : 'Create'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function RoleBadge({ role }: { role: User['role'] }) {
  const styles = {
    ADMIN: 'bg-purple-100 text-purple-800',
    TENANT_ADMIN: 'bg-blue-100 text-blue-800',
    TENANT_USER: 'bg-gray-100 text-gray-800',
  };

  const labels = {
    ADMIN: 'Admin',
    TENANT_ADMIN: 'Tenant Admin',
    TENANT_USER: 'User',
  };

  return (
    <span className={`px-2 py-1 text-xs font-medium rounded-full ${styles[role]}`}>
      {labels[role]}
    </span>
  );
}
