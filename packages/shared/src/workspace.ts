import { z } from 'zod';

// ============================================
// Shared APEX Hosting Types (Phase 2)
// ============================================

// Enums
export const WorkspacePlanEnum = z.enum(['LITE', 'FULL']);
export type WorkspacePlan = z.infer<typeof WorkspacePlanEnum>;

export const WorkspaceRequestStatusEnum = z.enum([
  'PENDING', 'APPROVED', 'PROVISIONING', 'REJECTED', 'COMPLETED', 'FAILED',
]);
export type WorkspaceRequestStatus = z.infer<typeof WorkspaceRequestStatusEnum>;

export const WorkspaceStatusEnum = z.enum([
  'CREATING', 'ACTIVE', 'SUSPENDED', 'DESTROYING', 'DESTROYED', 'ERROR',
]);
export type WorkspaceStatus = z.infer<typeof WorkspaceStatusEnum>;

export const SharedDatabaseStatusEnum = z.enum([
  'PENDING', 'VALIDATING', 'ACTIVE', 'FULL', 'MAINTENANCE', 'ERROR',
]);
export type SharedDatabaseStatus = z.infer<typeof SharedDatabaseStatusEnum>;

// Shared Database schemas
export const CreateSharedDatabaseSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  hostname: z.string().min(1),
  port: z.number().int().min(1).max(65535).default(1521),
  serviceName: z.string().default('FREEPDB1'),
  sysPassword: z.string().min(1),
  secretProvider: z.string().default('openbao'),
  ordsBaseUrl: z.string().url().optional(),
  maxWorkspaces: z.number().int().min(1).max(500).default(50),
  tenantId: z.string().optional(),
  resourceId: z.string().optional(),
  oracleVersion: z.string().optional(),
  apexVersion: z.string().optional(),
});
export type CreateSharedDatabaseInput = z.infer<typeof CreateSharedDatabaseSchema>;

export const UpdateSharedDatabaseSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
  ordsBaseUrl: z.string().url().optional(),
  maxWorkspaces: z.number().int().min(1).max(500).optional(),
  status: SharedDatabaseStatusEnum.optional(),
});
export type UpdateSharedDatabaseInput = z.infer<typeof UpdateSharedDatabaseSchema>;

// Workspace Request schemas
export const CreateWorkspaceRequestSchema = z.object({
  workspaceName: z.string()
    .min(1).max(30)
    .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, 'Must start with a letter, only letters/numbers/underscores'),
  plan: WorkspacePlanEnum.default('LITE'),
  sharedDatabaseId: z.string().optional(),
  requestedSubdomain: z.string()
    .min(3).max(30)
    .regex(/^[a-z][a-z0-9-]*$/, 'Lowercase letters, numbers, hyphens only')
    .optional(),
});
export type CreateWorkspaceRequestInput = z.infer<typeof CreateWorkspaceRequestSchema>;

// Admin approval
export const ReviewWorkspaceRequestSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  sharedDatabaseId: z.string().optional(),
  reviewNote: z.string().max(500).optional(),
});
export type ReviewWorkspaceRequestInput = z.infer<typeof ReviewWorkspaceRequestSchema>;
