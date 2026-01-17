/**
 * Secret provider interface
 * Each provider (Bitwarden, Vault, AWS, etc.) implements this interface
 */

export interface SecretValue {
  key: string;
  value: string;
}

export interface SecretProject {
  id: string;
  name: string;
}

export interface SecretProvider {
  /**
   * Provider name (bitwarden, vault, aws, etc.)
   */
  readonly name: string;

  /**
   * Create a new project/path for tenant secrets
   */
  createProject(tenantId: string, tenantName: string): Promise<SecretProject>;

  /**
   * Delete a tenant's project
   */
  deleteProject(projectId: string): Promise<void>;

  /**
   * Get all secrets for a tenant
   */
  getSecrets(projectId: string): Promise<SecretValue[]>;

  /**
   * Get a single secret
   */
  getSecret(projectId: string, key: string): Promise<string | null>;

  /**
   * Set a secret value
   */
  setSecret(projectId: string, key: string, value: string): Promise<void>;

  /**
   * Delete a secret
   */
  deleteSecret(projectId: string, key: string): Promise<void>;

  /**
   * Generate and store all required secrets for APEX provisioning
   */
  initializeTenantSecrets(projectId: string, config: TenantSecretConfig): Promise<void>;
}

export interface TenantSecretConfig {
  tenantName: string;
  proxmoxApiToken?: string; // Optional - can use platform token
  cloudflaredToken?: string; // Optional - tenant can provide later
}

/**
 * Required secrets for APEX provisioning
 */
export const REQUIRED_SECRETS = [
  'oracle_sys_password',
  'apex_admin_password',
  'apex_public_user_password',
  'ords_public_user_password',
  'root_password', // VM root password
] as const;

export const OPTIONAL_SECRETS = [
  'proxmox_api_token',
  'cloudflare_tunnel_token',
  'oracle_workspace_name',
  'oracle_workspace_password',
  'oracle_dev_username',
  'oracle_dev_password',
  'apex_dev_email',
] as const;

export type RequiredSecretKey = (typeof REQUIRED_SECRETS)[number];
export type OptionalSecretKey = (typeof OPTIONAL_SECRETS)[number];
export type SecretKey = RequiredSecretKey | OptionalSecretKey;
