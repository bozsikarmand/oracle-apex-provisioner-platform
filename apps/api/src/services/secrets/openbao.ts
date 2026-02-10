import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
} from './types.js';
import { generateTenantSecrets } from './generator.js';
import { getOpenBaoService } from '../openbao.js';

/**
 * OpenBao SecretProvider implementation
 *
 * Uses the existing OpenBaoService (KV v2 secrets engine) to implement
 * the SecretProvider interface for tenant secret management.
 *
 * Path structure: tenants/{tenantId}/{key}
 * Each tenant gets a KV path under the configured mount.
 */
export class OpenBaoProvider implements SecretProvider {
  readonly name = 'openbao';

  private get service() {
    return getOpenBaoService();
  }

  private tenantPath(tenantId: string): string {
    return `tenants/${tenantId}`;
  }

  async createProject(tenantId: string, _tenantName: string): Promise<SecretProject> {
    const path = this.tenantPath(tenantId);

    // Write an initial metadata entry to "create" the path
    await this.service.setSecret(path, { _created: new Date().toISOString() });

    return {
      id: path,
      name: `tenant-${tenantId}`,
    };
  }

  async deleteProject(projectId: string): Promise<void> {
    // Delete the entire KV path (metadata + all versions)
    await this.service.deleteSecret(projectId);
  }

  async getSecrets(projectId: string): Promise<SecretValue[]> {
    const data = await this.service.getSecret<Record<string, string>>(projectId);
    if (!data) {
      return [];
    }

    return Object.entries(data)
      .filter(([key]) => key !== '_created')
      .map(([key, value]) => ({ key, value: String(value) }));
  }

  async getSecret(projectId: string, key: string): Promise<string | null> {
    const data = await this.service.getSecret<Record<string, string>>(projectId);
    if (!data || !(key in data)) {
      return null;
    }
    return String(data[key]);
  }

  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    // Read existing data, merge, write back (KV v2 replaces entire data on write)
    const existing = await this.service.getSecret<Record<string, string>>(projectId) || {};
    existing[key] = value;
    await this.service.setSecret(projectId, existing);
  }

  async deleteSecret(projectId: string, key: string): Promise<void> {
    const existing = await this.service.getSecret<Record<string, string>>(projectId);
    if (!existing || !(key in existing)) {
      return;
    }
    delete existing[key];
    await this.service.setSecret(projectId, existing);
  }

  async initializeTenantSecrets(projectId: string, config: TenantSecretConfig): Promise<void> {
    const secrets = generateTenantSecrets();

    // Build full data object
    const data: Record<string, string> = {
      _created: new Date().toISOString(),
      ...secrets,
    };

    if (config.proxmoxApiToken) {
      data.proxmox_api_token = config.proxmoxApiToken;
    }
    if (config.cloudflaredToken) {
      data.cloudflare_tunnel_token = config.cloudflaredToken;
    }

    // Write all secrets in a single KV v2 write
    await this.service.setSecret(projectId, data);
  }
}
