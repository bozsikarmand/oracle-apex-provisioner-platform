import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
} from './types.js';
import { generateTenantSecrets, generateOraclePassword, generatePassword } from './generator.js';
import { getConfigService } from '../config.js';

interface InfisicalConfig {
  clientId: string;
  clientSecret: string;
  siteUrl: string;
}

interface InfisicalSecret {
  id: string;
  secretKey: string;
  secretValue: string;
  version: number;
  type: string;
  environment: string;
  secretPath: string;
}

/**
 * Infisical Secrets Manager provider
 *
 * Uses the Infisical API with Machine Identity authentication
 * Configuration is read from SystemConfig (setup wizard) or environment variables
 */
export class InfisicalProvider implements SecretProvider {
  readonly name = 'infisical';

  private accessToken: string | null = null;
  private tokenExpiry: Date | null = null;
  private cachedConfig: InfisicalConfig | null = null;

  /**
   * Get configuration from SystemConfig or environment variables
   */
  private async getConfig(): Promise<InfisicalConfig> {
    // Return cached config if available
    if (this.cachedConfig) {
      return this.cachedConfig;
    }

    const configService = getConfigService();

    // Try to get from SystemConfig first
    const dbClientId = await configService.getConfig<string>('infisical.clientId');
    const dbClientSecret = await configService.getConfig<string>('infisical.clientSecret');
    const dbSiteUrl = await configService.getConfig<string>('infisical.siteUrl');

    // Fallback to environment variables
    const clientId = dbClientId || process.env.INFISICAL_CLIENT_ID;
    const clientSecret = dbClientSecret || process.env.INFISICAL_CLIENT_SECRET;
    const siteUrl = dbSiteUrl || process.env.INFISICAL_SITE_URL || 'https://app.infisical.com';

    if (!clientId || !clientSecret) {
      throw new Error('Infisical credentials not configured. Complete setup wizard or set INFISICAL_CLIENT_ID and INFISICAL_CLIENT_SECRET environment variables.');
    }

    this.cachedConfig = { clientId, clientSecret, siteUrl };
    return this.cachedConfig;
  }

  /**
   * Clear cached configuration (call when config changes)
   */
  clearCache(): void {
    this.cachedConfig = null;
    this.accessToken = null;
    this.tokenExpiry = null;
  }

  /**
   * Test connection with provided credentials (static method for setup wizard)
   */
  static async testConnection(config: InfisicalConfig): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await fetch(`${config.siteUrl}/api/v1/auth/universal-auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: config.clientId,
          clientSecret: config.clientSecret,
        }),
      });

      if (!response.ok) {
        const error = await response.text();
        return { success: false, error: `Authentication failed: ${error}` };
      }

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Connection failed',
      };
    }
  }

  /**
   * Get access token using Machine Identity authentication
   */
  private async getAccessToken(): Promise<string> {
    // Return cached token if still valid (with 5 min buffer)
    if (this.accessToken && this.tokenExpiry && this.tokenExpiry > new Date(Date.now() + 5 * 60 * 1000)) {
      return this.accessToken;
    }

    const { clientId, clientSecret, siteUrl } = await this.getConfig();

    const response = await fetch(`${siteUrl}/api/v1/auth/universal-auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId,
        clientSecret,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Infisical authentication failed: ${error}`);
    }

    const data = await response.json();
    this.accessToken = data.accessToken;
    // Token expires in accessTokenTTL seconds, default to 7 days minus 1 hour buffer
    const ttlSeconds = data.accessTokenTTL || 7 * 24 * 60 * 60;
    this.tokenExpiry = new Date(Date.now() + (ttlSeconds - 3600) * 1000);

    return this.accessToken!;
  }

  /**
   * Make authenticated request to Infisical API
   */
  private async request<T = any>(
    path: string,
    options: RequestInit = {}
  ): Promise<T> {
    const { siteUrl } = await this.getConfig();
    const token = await this.getAccessToken();

    const response = await fetch(`${siteUrl}/api${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Infisical API error (${response.status}): ${error}`);
    }

    if (response.status === 204) {
      return null as T;
    }

    return response.json();
  }

  /**
   * Create a new project (workspace) for a tenant
   */
  async createProject(tenantId: string, tenantName: string): Promise<SecretProject> {
    const projectName = `apex-${tenantName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${tenantId.slice(0, 8)}`;

    // Create workspace
    const workspace = await this.request<{ workspace: { id: string; name: string } }>('/v1/workspace', {
      method: 'POST',
      body: JSON.stringify({
        projectName,
      }),
    });

    const projectId = workspace.workspace.id;

    // Create 'prod' environment if it doesn't exist
    try {
      await this.request(`/v1/workspace/${projectId}/environments`, {
        method: 'POST',
        body: JSON.stringify({
          name: 'Production',
          slug: 'prod',
        }),
      });
    } catch (error) {
      // Environment might already exist, ignore error
      console.log('Environment creation skipped (may already exist)');
    }

    return {
      id: projectId,
      name: workspace.workspace.name,
    };
  }

  /**
   * Delete a tenant's project (workspace)
   */
  async deleteProject(projectId: string): Promise<void> {
    await this.request(`/v1/workspace/${projectId}`, { method: 'DELETE' });
  }

  /**
   * Get all secrets for a tenant's project
   */
  async getSecrets(projectId: string): Promise<SecretValue[]> {
    try {
      const response = await this.request<{ secrets: InfisicalSecret[] }>(
        `/v3/secrets/raw?workspaceId=${projectId}&environment=prod&secretPath=/`
      );

      return (response.secrets || []).map((s) => ({
        key: s.secretKey,
        value: s.secretValue,
      }));
    } catch (error) {
      console.error('Failed to get secrets:', error);
      return [];
    }
  }

  /**
   * Get a single secret value
   */
  async getSecret(projectId: string, key: string): Promise<string | null> {
    try {
      const response = await this.request<{ secret: InfisicalSecret }>(
        `/v3/secrets/raw/${encodeURIComponent(key)}?workspaceId=${projectId}&environment=prod&secretPath=/`
      );
      return response.secret?.secretValue ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Set (create or update) a secret value
   */
  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    const existing = await this.getSecret(projectId, key);

    if (existing !== null) {
      // Update existing secret
      await this.request(`/v3/secrets/raw/${encodeURIComponent(key)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          workspaceId: projectId,
          environment: 'prod',
          secretPath: '/',
          secretValue: value,
        }),
      });
    } else {
      // Create new secret
      await this.request('/v3/secrets/raw', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: projectId,
          environment: 'prod',
          secretPath: '/',
          secretKey: key,
          secretValue: value,
          type: 'shared',
        }),
      });
    }
  }

  /**
   * Delete a secret
   */
  async deleteSecret(projectId: string, key: string): Promise<void> {
    try {
      await this.request(`/v3/secrets/raw/${encodeURIComponent(key)}`, {
        method: 'DELETE',
        body: JSON.stringify({
          workspaceId: projectId,
          environment: 'prod',
          secretPath: '/',
        }),
      });
    } catch {
      // Secret might not exist, ignore error
    }
  }

  /**
   * Initialize all required secrets for a tenant
   */
  async initializeTenantSecrets(projectId: string, config: TenantSecretConfig): Promise<void> {
    // Generate all required secrets
    const secrets = generateTenantSecrets();

    // Create all secrets
    await Promise.all(
      Object.entries(secrets).map(([key, value]) => this.setSecret(projectId, key, value))
    );

    // Add optional secrets if provided
    if (config.proxmoxApiToken) {
      await this.setSecret(projectId, 'proxmox_api_token', config.proxmoxApiToken);
    }

    if (config.cloudflaredToken) {
      await this.setSecret(projectId, 'cloudflare_tunnel_token', config.cloudflaredToken);
    }
  }

  /**
   * Initialize APEX deployment-specific secrets
   * Extended method for APEX deployments with more granular control
   */
  async initializeApexDeploymentSecrets(
    projectId: string,
    config: {
      generateSysPassword?: boolean;
      generateApexAdmin?: boolean;
      generateOrdsPasswords?: boolean;
      generateWorkspacePasswords?: boolean;
      generateLibPasswords?: boolean;
      generatePortfolioPassword?: boolean;
      customSecrets?: Record<string, string>;
    }
  ): Promise<Record<string, string>> {
    const generated: Record<string, string> = {};

    // Oracle SYS password
    if (config.generateSysPassword) {
      generated['oracle-sys-password'] = generateOraclePassword(20);
    }

    // APEX admin password
    if (config.generateApexAdmin) {
      generated['apex-admin-password'] = generateOraclePassword(20);
    }

    // ORDS passwords
    if (config.generateOrdsPasswords) {
      generated['apex-public-user-password'] = generateOraclePassword(20);
      generated['ords-public-user-password'] = generateOraclePassword(20);
    }

    // Workspace passwords
    if (config.generateWorkspacePasswords) {
      generated['oracle-workspace-password'] = generateOraclePassword(20);
      generated['oracle-dev-password'] = generateOraclePassword(20);
    }

    // LIB schema passwords
    if (config.generateLibPasswords) {
      generated['oracle-lib-password'] = generateOraclePassword(20);
      generated['oracle-lib-log-password'] = generateOraclePassword(20);
    }

    // Portfolio API password
    if (config.generatePortfolioPassword) {
      generated['portfolio-schema-password'] = generateOraclePassword(20);
    }

    // Root password (always generate if any password is requested)
    if (Object.keys(generated).length > 0) {
      generated['root-password'] = generatePassword(24);
    }

    // Merge with custom secrets
    const allSecrets = { ...generated, ...(config.customSecrets || {}) };

    // Store all secrets in Infisical
    await Promise.all(
      Object.entries(allSecrets).map(([key, value]) => this.setSecret(projectId, key, value))
    );

    return generated;
  }

  /**
   * Get all secrets as a key-value map
   * Useful for passing to Terraform
   */
  async getSecretsMap(projectId: string): Promise<Record<string, string>> {
    const secrets = await this.getSecrets(projectId);
    const map: Record<string, string> = {};
    for (const s of secrets) {
      map[s.key] = s.value;
    }
    return map;
  }
}
