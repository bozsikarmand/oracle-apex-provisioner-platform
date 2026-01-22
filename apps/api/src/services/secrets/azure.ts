import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
} from './types.js';
import { generateTenantSecrets } from './generator.js';

/**
 * Azure Key Vault provider
 *
 * Uses Azure REST API to manage secrets
 * Requires AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, and AZURE_KEY_VAULT_URL
 */
export class AzureKeyVaultProvider implements SecretProvider {
  readonly name = 'azure';
  private accessToken: string | null = null;
  private tokenExpiry: number = 0;

  private getConfig() {
    const tenantId = process.env.AZURE_TENANT_ID;
    const clientId = process.env.AZURE_CLIENT_ID;
    const clientSecret = process.env.AZURE_CLIENT_SECRET;
    const vaultUrl = process.env.AZURE_KEY_VAULT_URL;

    if (!tenantId || !clientId || !clientSecret || !vaultUrl) {
      throw new Error(
        'AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, and AZURE_KEY_VAULT_URL are required'
      );
    }

    return { tenantId, clientId, clientSecret, vaultUrl };
  }

  private async getAccessToken(): Promise<string> {
    // Return cached token if still valid
    if (this.accessToken && Date.now() < this.tokenExpiry - 60000) {
      return this.accessToken;
    }

    const { tenantId, clientId, clientSecret } = this.getConfig();

    const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;

    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'https://vault.azure.net/.default',
        grant_type: 'client_credentials',
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Azure authentication failed: ${error}`);
    }

    const data = await response.json();
    this.accessToken = data.access_token;
    this.tokenExpiry = Date.now() + data.expires_in * 1000;

    return this.accessToken!;
  }

  private async makeRequest<T>(
    method: string,
    path: string,
    body?: any
  ): Promise<T> {
    const { vaultUrl } = this.getConfig();
    const token = await this.getAccessToken();

    const url = `${vaultUrl}${path}?api-version=7.4`;

    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      if (response.status === 404) {
        return null as T;
      }
      const error = await response.text();
      throw new Error(`Azure Key Vault error: ${error}`);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return response.json() as Promise<T>;
  }

  private normalizeSecretName(key: string): string {
    // Azure Key Vault secret names can only contain alphanumeric characters and dashes
    return key.replace(/_/g, '-').replace(/[^a-zA-Z0-9-]/g, '');
  }

  private denormalizeSecretName(name: string): string {
    // Convert back to original format
    return name.replace(/-/g, '_');
  }

  async createProject(tenantId: string, tenantName: string): Promise<SecretProject> {
    // Azure Key Vault doesn't have projects - we use a prefix for secret names
    const prefix = `apex-${tenantName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${tenantId.slice(0, 8)}`;

    // Create a metadata secret to track this "project"
    await this.setSecret(prefix, '_metadata', JSON.stringify({
      tenantId,
      tenantName,
      createdAt: new Date().toISOString(),
    }));

    return {
      id: prefix,
      name: `apex-${tenantName}`,
    };
  }

  async deleteProject(projectId: string): Promise<void> {
    // List and delete all secrets with this prefix
    const secrets = await this.getSecrets(projectId);

    for (const secret of secrets) {
      await this.deleteSecret(projectId, secret.key);
    }

    // Delete metadata secret
    try {
      await this.deleteSecret(projectId, '_metadata');
    } catch {
      // Ignore if metadata doesn't exist
    }
  }

  async getSecrets(projectId: string): Promise<SecretValue[]> {
    const result = await this.makeRequest<{ value: { id: string }[] }>(
      'GET',
      '/secrets'
    );

    if (!result?.value) return [];

    const prefix = this.normalizeSecretName(`${projectId}-`);
    const secrets: SecretValue[] = [];

    for (const item of result.value) {
      const fullName = item.id.split('/').pop() || '';

      if (fullName.startsWith(prefix) && !fullName.endsWith('-metadata')) {
        const key = this.denormalizeSecretName(fullName.replace(prefix, ''));
        const value = await this.getSecret(projectId, key);
        if (value !== null) {
          secrets.push({ key, value });
        }
      }
    }

    return secrets;
  }

  async getSecret(projectId: string, key: string): Promise<string | null> {
    const secretName = this.normalizeSecretName(`${projectId}-${key}`);

    try {
      const result = await this.makeRequest<{ value: string }>(
        'GET',
        `/secrets/${secretName}`
      );
      return result?.value ?? null;
    } catch {
      return null;
    }
  }

  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    const secretName = this.normalizeSecretName(`${projectId}-${key}`);

    await this.makeRequest('PUT', `/secrets/${secretName}`, {
      value,
      attributes: {
        enabled: true,
      },
      tags: {
        projectId,
        key,
        managedBy: 'apex-provisioner',
      },
    });
  }

  async deleteSecret(projectId: string, key: string): Promise<void> {
    const secretName = this.normalizeSecretName(`${projectId}-${key}`);
    await this.makeRequest('DELETE', `/secrets/${secretName}`);
  }

  async initializeTenantSecrets(projectId: string, config: TenantSecretConfig): Promise<void> {
    const secrets = generateTenantSecrets();

    await Promise.all(
      Object.entries(secrets).map(([key, value]) => this.setSecret(projectId, key, value))
    );

    if (config.proxmoxApiToken) {
      await this.setSecret(projectId, 'proxmox_api_token', config.proxmoxApiToken);
    }

    if (config.cloudflaredToken) {
      await this.setSecret(projectId, 'cloudflare_tunnel_token', config.cloudflaredToken);
    }
  }
}
