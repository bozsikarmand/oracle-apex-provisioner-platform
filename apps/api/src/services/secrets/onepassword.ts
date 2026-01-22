import { exec } from 'child_process';
import { promisify } from 'util';
import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
} from './types.js';
import { generateTenantSecrets } from './generator.js';

const execAsync = promisify(exec);

/**
 * 1Password provider
 *
 * Uses the `op` CLI tool or Connect Server API to manage secrets
 * Requires OP_SERVICE_ACCOUNT_TOKEN or OP_CONNECT_HOST + OP_CONNECT_TOKEN
 */
export class OnePasswordProvider implements SecretProvider {
  readonly name = '1password';
  private useConnect: boolean;
  private connectHost: string | null = null;
  private connectToken: string | null = null;

  constructor() {
    this.connectHost = process.env.OP_CONNECT_HOST || null;
    this.connectToken = process.env.OP_CONNECT_TOKEN || null;
    this.useConnect = !!(this.connectHost && this.connectToken);
  }

  private getConfig() {
    if (this.useConnect) {
      return {
        host: this.connectHost!,
        token: this.connectToken!,
      };
    }

    const token = process.env.OP_SERVICE_ACCOUNT_TOKEN;
    if (!token) {
      throw new Error(
        'OP_SERVICE_ACCOUNT_TOKEN or (OP_CONNECT_HOST + OP_CONNECT_TOKEN) environment variables are required'
      );
    }

    return { token };
  }

  private async runOp(command: string): Promise<string> {
    const config = this.getConfig();

    try {
      const { stdout } = await execAsync(`op ${command}`, {
        env: {
          ...process.env,
          OP_SERVICE_ACCOUNT_TOKEN: 'token' in config ? config.token : undefined,
        },
      });
      return stdout.trim();
    } catch (error: any) {
      throw new Error(`1Password CLI error: ${error.stderr || error.message}`);
    }
  }

  private async makeConnectRequest<T>(
    method: string,
    path: string,
    body?: any
  ): Promise<T> {
    const { host, token } = this.getConfig() as { host: string; token: string };

    const response = await fetch(`${host}/v1${path}`, {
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
      throw new Error(`1Password Connect error: ${error}`);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return response.json() as Promise<T>;
  }

  async createProject(tenantId: string, tenantName: string): Promise<SecretProject> {
    const vaultName = `apex-${tenantName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${tenantId.slice(0, 8)}`;

    if (this.useConnect) {
      // Create vault via Connect API
      const vault = await this.makeConnectRequest<{ id: string; name: string }>(
        'POST',
        '/vaults',
        {
          name: vaultName,
          description: `APEX Provisioner secrets for tenant ${tenantName}`,
        }
      );

      return {
        id: vault.id,
        name: vault.name,
      };
    }

    // Create vault via CLI
    const output = await this.runOp(`vault create "${vaultName}" --format json`);
    const vault = JSON.parse(output);

    return {
      id: vault.id,
      name: vault.name,
    };
  }

  async deleteProject(projectId: string): Promise<void> {
    if (this.useConnect) {
      await this.makeConnectRequest('DELETE', `/vaults/${projectId}`);
      return;
    }

    await this.runOp(`vault delete ${projectId}`);
  }

  async getSecrets(projectId: string): Promise<SecretValue[]> {
    if (this.useConnect) {
      const items = await this.makeConnectRequest<{ id: string; title: string }[]>(
        'GET',
        `/vaults/${projectId}/items`
      );

      if (!items) return [];

      const secrets: SecretValue[] = [];
      for (const item of items) {
        const value = await this.getSecret(projectId, item.title);
        if (value !== null) {
          secrets.push({ key: item.title, value });
        }
      }
      return secrets;
    }

    // CLI version
    const output = await this.runOp(`item list --vault ${projectId} --format json`);
    const items = JSON.parse(output);

    const secrets: SecretValue[] = [];
    for (const item of items) {
      const value = await this.getSecret(projectId, item.title);
      if (value !== null) {
        secrets.push({ key: item.title, value });
      }
    }
    return secrets;
  }

  async getSecret(projectId: string, key: string): Promise<string | null> {
    try {
      if (this.useConnect) {
        // First find the item
        const items = await this.makeConnectRequest<{ id: string; title: string }[]>(
          'GET',
          `/vaults/${projectId}/items`
        );

        const item = items?.find((i) => i.title === key);
        if (!item) return null;

        const fullItem = await this.makeConnectRequest<{
          fields: { label: string; value: string }[];
        }>('GET', `/vaults/${projectId}/items/${item.id}`);

        const passwordField = fullItem?.fields?.find(
          (f) => f.label === 'password' || f.label === 'credential'
        );
        return passwordField?.value ?? null;
      }

      // CLI version - read from item
      const output = await this.runOp(
        `item get "${key}" --vault ${projectId} --fields password --format json`
      );
      const field = JSON.parse(output);
      return field.value || null;
    } catch {
      return null;
    }
  }

  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    if (this.useConnect) {
      // Check if item exists
      const items = await this.makeConnectRequest<{ id: string; title: string }[]>(
        'GET',
        `/vaults/${projectId}/items`
      );

      const existingItem = items?.find((i) => i.title === key);

      if (existingItem) {
        // Update existing item
        await this.makeConnectRequest('PATCH', `/vaults/${projectId}/items/${existingItem.id}`, [
          {
            op: 'replace',
            path: '/fields/password/value',
            value,
          },
        ]);
      } else {
        // Create new item
        await this.makeConnectRequest('POST', `/vaults/${projectId}/items`, {
          vault: { id: projectId },
          title: key,
          category: 'PASSWORD',
          fields: [
            {
              id: 'password',
              label: 'password',
              type: 'CONCEALED',
              value,
            },
          ],
          tags: ['apex-provisioner'],
        });
      }
      return;
    }

    // CLI version - try to update, create if not exists
    try {
      await this.runOp(
        `item edit "${key}" --vault ${projectId} password="${value}"`
      );
    } catch {
      // Item doesn't exist, create it
      await this.runOp(
        `item create --category password --vault ${projectId} --title "${key}" password="${value}"`
      );
    }
  }

  async deleteSecret(projectId: string, key: string): Promise<void> {
    if (this.useConnect) {
      const items = await this.makeConnectRequest<{ id: string; title: string }[]>(
        'GET',
        `/vaults/${projectId}/items`
      );

      const item = items?.find((i) => i.title === key);
      if (item) {
        await this.makeConnectRequest('DELETE', `/vaults/${projectId}/items/${item.id}`);
      }
      return;
    }

    await this.runOp(`item delete "${key}" --vault ${projectId}`);
  }

  async initializeTenantSecrets(projectId: string, config: TenantSecretConfig): Promise<void> {
    const secrets = generateTenantSecrets();

    // Create secrets sequentially to avoid rate limits
    for (const [key, value] of Object.entries(secrets)) {
      await this.setSecret(projectId, key, value);
    }

    if (config.proxmoxApiToken) {
      await this.setSecret(projectId, 'proxmox_api_token', config.proxmoxApiToken);
    }

    if (config.cloudflaredToken) {
      await this.setSecret(projectId, 'cloudflare_tunnel_token', config.cloudflaredToken);
    }
  }
}
