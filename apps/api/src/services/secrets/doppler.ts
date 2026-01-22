import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
} from './types.js';
import { generateTenantSecrets } from './generator.js';

/**
 * Doppler provider
 *
 * Uses Doppler REST API to manage secrets
 * Requires DOPPLER_TOKEN (Service Token or Personal Token)
 * Optionally DOPPLER_PROJECT for default project
 */
export class DopplerProvider implements SecretProvider {
  readonly name = 'doppler';
  private baseUrl = 'https://api.doppler.com/v3';

  private getToken(): string {
    const token = process.env.DOPPLER_TOKEN;
    if (!token) {
      throw new Error('DOPPLER_TOKEN environment variable is required');
    }
    return token;
  }

  private async makeRequest<T>(
    method: string,
    path: string,
    body?: any
  ): Promise<T> {
    const token = this.getToken();

    const response = await fetch(`${this.baseUrl}${path}`, {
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
      const error = await response.json().catch(() => ({ message: 'Unknown error' }));
      throw new Error(`Doppler API error: ${(error as any).message || response.statusText}`);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return response.json() as Promise<T>;
  }

  async createProject(tenantId: string, tenantName: string): Promise<SecretProject> {
    const projectName = `apex-${tenantName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${tenantId.slice(0, 8)}`;

    // Create project
    const project = await this.makeRequest<{ project: { slug: string; name: string } }>(
      'POST',
      '/projects',
      {
        name: projectName,
        description: `APEX Provisioner secrets for tenant ${tenantName}`,
      }
    );

    // Create production environment/config
    await this.makeRequest('POST', '/configs', {
      project: project.project.slug,
      environment: 'prd',
      config: 'prd',
    });

    // Store the config identifier as the project ID
    return {
      id: `${project.project.slug}:prd`,
      name: project.project.name,
    };
  }

  async deleteProject(projectId: string): Promise<void> {
    const [project] = projectId.split(':');

    await this.makeRequest('DELETE', `/projects/project`, {
      project,
    });
  }

  async getSecrets(projectId: string): Promise<SecretValue[]> {
    const [project, config] = projectId.split(':');

    const result = await this.makeRequest<{ secrets: Record<string, { raw: string }> }>(
      'GET',
      `/configs/config/secrets?project=${project}&config=${config}`
    );

    if (!result?.secrets) return [];

    return Object.entries(result.secrets).map(([key, value]) => ({
      key,
      value: value.raw,
    }));
  }

  async getSecret(projectId: string, key: string): Promise<string | null> {
    const [project, config] = projectId.split(':');

    try {
      const result = await this.makeRequest<{ value: { raw: string } }>(
        'GET',
        `/configs/config/secret?project=${project}&config=${config}&name=${key}`
      );
      return result?.value?.raw ?? null;
    } catch {
      return null;
    }
  }

  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    const [project, config] = projectId.split(':');

    await this.makeRequest('POST', '/configs/config/secrets', {
      project,
      config,
      secrets: {
        [key]: value,
      },
    });
  }

  async deleteSecret(projectId: string, key: string): Promise<void> {
    const [project, config] = projectId.split(':');

    await this.makeRequest('DELETE', '/configs/config/secret', {
      project,
      config,
      name: key,
    });
  }

  async initializeTenantSecrets(projectId: string, config: TenantSecretConfig): Promise<void> {
    const secrets = generateTenantSecrets();
    const [project, configName] = projectId.split(':');

    // Set all secrets in one batch request
    const allSecrets: Record<string, string> = { ...secrets };

    if (config.proxmoxApiToken) {
      allSecrets.proxmox_api_token = config.proxmoxApiToken;
    }

    if (config.cloudflaredToken) {
      allSecrets.cloudflare_tunnel_token = config.cloudflaredToken;
    }

    await this.makeRequest('POST', '/configs/config/secrets', {
      project,
      config: configName,
      secrets: allSecrets,
    });
  }

  /**
   * Get all secrets as a map (convenience method for APEX deployment)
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
