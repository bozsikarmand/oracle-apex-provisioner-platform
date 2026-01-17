import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
} from './types.js';
import { generateTenantSecrets } from './generator.js';

/**
 * HashiCorp Vault provider
 *
 * Uses the Vault HTTP API
 * Requires VAULT_ADDR and VAULT_TOKEN environment variables
 */
export class VaultProvider implements SecretProvider {
  readonly name = 'vault';

  private getConfig() {
    const addr = process.env.VAULT_ADDR;
    const token = process.env.VAULT_TOKEN;

    if (!addr || !token) {
      throw new Error('VAULT_ADDR and VAULT_TOKEN environment variables are required');
    }

    return { addr, token };
  }

  private async request(path: string, options: RequestInit = {}): Promise<any> {
    const { addr, token } = this.getConfig();

    const response = await fetch(`${addr}/v1/${path}`, {
      ...options,
      headers: {
        'X-Vault-Token': token,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Vault API error: ${error}`);
    }

    if (response.status === 204) {
      return null;
    }

    return response.json();
  }

  async createProject(tenantId: string, tenantName: string): Promise<SecretProject> {
    // In Vault, we use a path prefix as the "project"
    const projectPath = `apex-provisioner/${tenantName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${tenantId.slice(0, 8)}`;

    // No explicit creation needed in KV v2, path is created on first write
    return {
      id: projectPath,
      name: projectPath,
    };
  }

  async deleteProject(projectId: string): Promise<void> {
    // Delete all secrets under the path
    try {
      const secrets = await this.getSecrets(projectId);
      await Promise.all(secrets.map((s) => this.deleteSecret(projectId, s.key)));

      // Delete metadata
      await this.request(`secret/metadata/${projectId}`, { method: 'DELETE' });
    } catch {
      // Ignore errors if path doesn't exist
    }
  }

  async getSecrets(projectId: string): Promise<SecretValue[]> {
    try {
      const response = await this.request(`secret/data/${projectId}`);
      const data = response?.data?.data || {};

      return Object.entries(data).map(([key, value]) => ({
        key,
        value: value as string,
      }));
    } catch {
      return [];
    }
  }

  async getSecret(projectId: string, key: string): Promise<string | null> {
    try {
      const response = await this.request(`secret/data/${projectId}`);
      return response?.data?.data?.[key] ?? null;
    } catch {
      return null;
    }
  }

  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    // Get existing secrets
    const secrets = await this.getSecrets(projectId);
    const data: Record<string, string> = {};

    for (const s of secrets) {
      data[s.key] = s.value;
    }

    // Add/update the secret
    data[key] = value;

    // Write all secrets (KV v2 requires full document)
    await this.request(`secret/data/${projectId}`, {
      method: 'POST',
      body: JSON.stringify({ data }),
    });
  }

  async deleteSecret(projectId: string, key: string): Promise<void> {
    const secrets = await this.getSecrets(projectId);
    const data: Record<string, string> = {};

    for (const s of secrets) {
      if (s.key !== key) {
        data[s.key] = s.value;
      }
    }

    if (Object.keys(data).length > 0) {
      await this.request(`secret/data/${projectId}`, {
        method: 'POST',
        body: JSON.stringify({ data }),
      });
    } else {
      // Delete the entire path if no secrets left
      await this.request(`secret/metadata/${projectId}`, { method: 'DELETE' });
    }
  }

  async initializeTenantSecrets(projectId: string, config: TenantSecretConfig): Promise<void> {
    const secrets = generateTenantSecrets();

    // Build full secret document
    const data: Record<string, string> = { ...secrets };

    if (config.proxmoxApiToken) {
      data.proxmox_api_token = config.proxmoxApiToken;
    }

    if (config.cloudflaredToken) {
      data.cloudflare_tunnel_token = config.cloudflaredToken;
    }

    // Write all secrets at once
    await this.request(`secret/data/${projectId}`, {
      method: 'POST',
      body: JSON.stringify({ data }),
    });
  }
}
