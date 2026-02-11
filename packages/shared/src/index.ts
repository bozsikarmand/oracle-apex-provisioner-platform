import { z } from 'zod';

// Re-export APEX deployment schemas
export * from './apex.js';

// Re-export workspace/shared hosting schemas
export * from './workspace.js';

// Tenant schemas
export const TenantStatusEnum = z.enum(['PENDING', 'ACTIVE', 'SUSPENDED', 'DELETED']);
export type TenantStatus = z.infer<typeof TenantStatusEnum>;

export const SecretProviderEnum = z.enum([
  'bitwarden',
  'vault',
  'aws',
  'azure',
  'gcp',
  '1password',
  'doppler',
  'infisical',
]);
export type SecretProvider = z.infer<typeof SecretProviderEnum>;

export const CreateTenantSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  secretProvider: SecretProviderEnum.default('bitwarden'),
  proxmoxNode: z.string().default('pve'),
  networkPrefix: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/).default('192.168.100'),
  vmIdOffset: z.number().int().min(100).max(9000).default(100),
});
export type CreateTenantInput = z.infer<typeof CreateTenantSchema>;

export const TenantSchema = CreateTenantSchema.extend({
  id: z.string(),
  status: TenantStatusEnum,
  secretProjectId: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Tenant = z.infer<typeof TenantSchema>;

// Job schemas
export const JobTypeEnum = z.enum([
  'PROVISION_FULL',
  'PROVISION_DB',
  'PROVISION_WEB',
  'PROVISION_PROXY',
  'DESTROY',
  'UPDATE_SECRETS',
  'BACKUP',
  'RESTORE',
  // APEX-specific deployment jobs
  'APEX_DEPLOY_FULL',
  'APEX_DEPLOY_DB',
  'APEX_DEPLOY_WEB',
  'APEX_CONFIGURE',
  'APEX_DESTROY',
  // Shared workspace provisioning
  'WORKSPACE_PROVISION_LITE',
  'WORKSPACE_PROVISION_FULL',
  'WORKSPACE_DESTROY',
]);
export type JobType = z.infer<typeof JobTypeEnum>;

export const JobStatusEnum = z.enum([
  'PENDING',
  'QUEUED',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
]);
export type JobStatus = z.infer<typeof JobStatusEnum>;

export const CreateJobSchema = z.object({
  tenantId: z.string().optional(),
  type: JobTypeEnum,
  input: z.record(z.unknown()).optional(),
});
export type CreateJobInput = z.infer<typeof CreateJobSchema>;

export const JobSchema = z.object({
  id: z.string(),
  tenantId: z.string().nullable(),
  type: JobTypeEnum,
  status: JobStatusEnum,
  input: z.record(z.unknown()).nullable(),
  output: z.record(z.unknown()).nullable(),
  error: z.string().nullable(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Job = z.infer<typeof JobSchema>;

// API response types
export interface ApiError {
  error: string;
  details?: unknown;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}
