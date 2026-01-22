import { z } from 'zod';

// ============================================
// APEX Deployment Enums
// ============================================

export const ApexArchitectureEnum = z.enum(['SINGLE_VM', 'MULTI_VM']);
export type ApexArchitecture = z.infer<typeof ApexArchitectureEnum>;

export const OrdsServerTypeEnum = z.enum(['STANDALONE', 'TOMCAT']);
export type OrdsServerType = z.infer<typeof OrdsServerTypeEnum>;

export const OracleVersionEnum = z.enum(['ORACLE_19C', 'ORACLE_21C', 'ORACLE_23AI', 'ORACLE_26AI']);
export type OracleVersion = z.infer<typeof OracleVersionEnum>;

export const OracleEditionEnum = z.enum(['free', 'xe']);
export type OracleEdition = z.infer<typeof OracleEditionEnum>;

export const ComponentSourceEnum = z.enum(['NEW', 'EXISTING', 'EXISTING_VM']);
export type ComponentSource = z.infer<typeof ComponentSourceEnum>;

export const DeploymentStatusEnum = z.enum([
  'PENDING',
  'CONFIGURING',
  'DEPLOYING',
  'RUNNING',
  'ERROR',
  'DESTROYED',
]);
export type DeploymentStatus = z.infer<typeof DeploymentStatusEnum>;

// ============================================
// Component Configuration Schemas
// ============================================

export const ApexDbConfigSchema = z.object({
  source: ComponentSourceEnum.default('NEW'),

  // For NEW database
  vmCores: z.number().int().min(2).max(32).default(4),
  vmMemoryMb: z.number().int().min(8192).max(131072).default(16384),
  vmDiskGb: z.number().int().min(30).max(500).default(50),
  vmDataDiskGb: z.number().int().min(50).max(2000).default(100),
  ipAddress: z.string().ip().optional().nullable(),

  // For EXISTING database
  hostname: z.string().optional().nullable(),
  port: z.number().int().min(1).max(65535).default(1521),
  serviceName: z.string().optional().nullable(),

  // For EXISTING_VM - use existing Proxmox VM
  existingVmId: z.number().int().optional().nullable(),
}).refine(
  (data) => {
    if (data.source === 'EXISTING') {
      return !!data.hostname;
    }
    if (data.source === 'EXISTING_VM') {
      return !!data.existingVmId;
    }
    return true;
  },
  { message: 'Hostname or VM ID is required for existing source', path: ['hostname'] }
);
export type ApexDbConfig = z.infer<typeof ApexDbConfigSchema>;

export const ApexWebConfigSchema = z.object({
  source: ComponentSourceEnum.default('NEW'),

  // For NEW web server
  vmCores: z.number().int().min(1).max(16).default(2),
  vmMemoryMb: z.number().int().min(2048).max(32768).default(4096),
  vmDiskGb: z.number().int().min(20).max(200).default(30),
  ipAddress: z.string().ip().optional().nullable(),

  // For EXISTING web server
  ordsEndpoint: z.string().url().optional().nullable(),

  // For EXISTING_VM - use existing Proxmox VM
  existingVmId: z.number().int().optional().nullable(),
}).refine(
  (data) => {
    if (data.source === 'EXISTING') {
      return !!data.ordsEndpoint;
    }
    if (data.source === 'EXISTING_VM') {
      return !!data.existingVmId;
    }
    return true;
  },
  { message: 'ORDS endpoint or VM ID is required for existing source', path: ['ordsEndpoint'] }
);
export type ApexWebConfig = z.infer<typeof ApexWebConfigSchema>;

export const ApexProxyConfigSchema = z.object({
  source: ComponentSourceEnum.default('NEW'),

  // For NEW proxy
  vmCores: z.number().int().min(1).max(8).default(1),
  vmMemoryMb: z.number().int().min(512).max(8192).default(1024),
  vmDiskGb: z.number().int().min(10).max(100).default(20),
  ipAddress: z.string().ip().optional().nullable(),

  // For EXISTING proxy - use shared proxy
  useSharedProxy: z.boolean().default(false),
  sharedProxyIp: z.string().ip().optional().nullable(),

  // For EXISTING_VM - use existing Proxmox VM
  existingVmId: z.number().int().optional().nullable(),
}).refine(
  (data) => {
    if (data.source === 'EXISTING' || data.useSharedProxy) {
      return !!data.sharedProxyIp;
    }
    if (data.source === 'EXISTING_VM') {
      return !!data.existingVmId;
    }
    return true;
  },
  { message: 'Shared proxy IP or VM ID is required when using existing source', path: ['sharedProxyIp'] }
);
export type ApexProxyConfig = z.infer<typeof ApexProxyConfigSchema>;

// ============================================
// Main Deployment Schema
// ============================================

export const CreateApexDeploymentSchema = z.object({
  tenantId: z.string().min(1),

  // Architecture
  architecture: ApexArchitectureEnum.default('MULTI_VM'),
  ordsServerType: OrdsServerTypeEnum.default('TOMCAT'),

  // Versions
  oracleVersion: OracleVersionEnum.default('ORACLE_26AI'),
  oracleEdition: OracleEditionEnum.default('free'),
  apexVersion: z.string().default('24.2'),
  ordsVersion: z.string().default('25.1'),
  tomcatVersion: z.string().default('9.0.113'),

  // Network
  privateNetworkBridge: z.string().default('vmbr1'),
  privateNetworkSubnet: z
    .string()
    .regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\/\d{1,2}$/)
    .default('192.168.100.0/24'),
  vmNamePrefix: z.string().min(1).max(50).default('apex-prod'),

  // Domain and public access
  domain: z.string().optional().nullable(),
  useCloudflare: z.boolean().default(true),
  cloudflareTunnelToken: z.string().optional().nullable(),
  enableLandingPage: z.boolean().default(false),
  warpAccessEnabled: z.boolean().default(false),

  // APEX workspace
  workspaceName: z.string().max(30).optional().nullable(),
  adminEmail: z.string().email().optional().nullable(),

  // Optional custom schemas
  enableLibSchema: z.boolean().default(false),
  enablePortfolioApi: z.boolean().default(false),

  // Component configurations
  dbConfig: ApexDbConfigSchema.optional(),
  webConfig: ApexWebConfigSchema.optional(),
  proxyConfig: ApexProxyConfigSchema.optional(),
});
export type CreateApexDeploymentInput = z.infer<typeof CreateApexDeploymentSchema>;

export const UpdateApexDeploymentSchema = CreateApexDeploymentSchema.partial().omit({
  tenantId: true,
});
export type UpdateApexDeploymentInput = z.infer<typeof UpdateApexDeploymentSchema>;

// ============================================
// Full Deployment Schema (with ID and timestamps)
// ============================================

export const ApexDeploymentSchema = z.object({
  id: z.string(),
  tenantId: z.string(),

  architecture: ApexArchitectureEnum,
  ordsServerType: OrdsServerTypeEnum,

  oracleVersion: OracleVersionEnum,
  oracleEdition: z.string(),
  apexVersion: z.string(),
  ordsVersion: z.string(),
  tomcatVersion: z.string(),

  dbSource: ComponentSourceEnum,
  webSource: ComponentSourceEnum,
  proxySource: ComponentSourceEnum,

  privateNetworkBridge: z.string(),
  privateNetworkSubnet: z.string(),
  vmNamePrefix: z.string(),

  domain: z.string().nullable(),
  useCloudflare: z.boolean(),
  enableLandingPage: z.boolean(),
  warpAccessEnabled: z.boolean(),

  workspaceName: z.string().nullable(),
  adminEmail: z.string().nullable(),

  enableLibSchema: z.boolean(),
  enablePortfolioApi: z.boolean(),

  status: DeploymentStatusEnum,

  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),

  dbConfig: z
    .object({
      id: z.string(),
      vmCores: z.number(),
      vmMemoryMb: z.number(),
      vmDiskGb: z.number(),
      vmDataDiskGb: z.number(),
      ipAddress: z.string().nullable(),
      hostname: z.string().nullable(),
      port: z.number().nullable(),
      serviceName: z.string().nullable(),
      existingVmId: z.number().nullable(),
    })
    .nullable(),

  webConfig: z
    .object({
      id: z.string(),
      vmCores: z.number(),
      vmMemoryMb: z.number(),
      vmDiskGb: z.number(),
      ipAddress: z.string().nullable(),
      ordsEndpoint: z.string().nullable(),
      existingVmId: z.number().nullable(),
    })
    .nullable(),

  proxyConfig: z
    .object({
      id: z.string(),
      vmCores: z.number(),
      vmMemoryMb: z.number(),
      vmDiskGb: z.number(),
      ipAddress: z.string().nullable(),
      useSharedProxy: z.boolean(),
      sharedProxyIp: z.string().nullable(),
      existingVmId: z.number().nullable(),
    })
    .nullable(),
});
export type ApexDeployment = z.infer<typeof ApexDeploymentSchema>;

// ============================================
// Deployment Options Response
// ============================================

export interface ApexDeploymentOption {
  value: string;
  label: string;
  description: string;
}

export interface ApexDeploymentOptions {
  architectures: ApexDeploymentOption[];
  ordsServerTypes: ApexDeploymentOption[];
  oracleVersions: ApexDeploymentOption[];
  oracleEditions: ApexDeploymentOption[];
  apexVersions: Array<{ value: string; label: string }>;
}

// ============================================
// Deploy Action Schema
// ============================================

export const ApexDeployActionEnum = z.enum(['FULL', 'DB', 'WEB', 'CONFIGURE']);
export type ApexDeployAction = z.infer<typeof ApexDeployActionEnum>;

export const StartApexDeploymentSchema = z.object({
  deployType: ApexDeployActionEnum.default('FULL'),
});
export type StartApexDeploymentInput = z.infer<typeof StartApexDeploymentSchema>;
