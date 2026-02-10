import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
  REQUIRED_SECRETS,
} from './types.js';
import { generateTenantSecrets } from './generator.js';

const execFileAsync = promisify(execFile);

/**
 * Bitwarden Secrets Manager provider
 *
 * Uses the `bws` CLI tool to manage secrets
 * Requires BWS_ACCESS_TOKEN environment variable
 */
export class BitwardenProvider implements SecretProvider {
  readonly name = 'bitwarden';

  private async runBws(args: string[]): Promise<string> {
    const token = process.env.BWS_ACCESS_TOKEN;
    if (!token) {
      throw new Error('BWS_ACCESS_TOKEN environment variable is required');
    }

    try {
      const { stdout } = await execFileAsync('bws', args, {
        env: { ...process.env, BWS_ACCESS_TOKEN: token },
      });
      return stdout.trim();
    } catch (error: any) {
      throw new Error(`Bitwarden CLI error: ${error.stderr || error.message}`);
    }
  }

  async createProject(tenantId: string, tenantName: string): Promise<SecretProject> {
    const projectName = `apex-${tenantName.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${tenantId.slice(0, 8)}`;

    // Create project
    const output = await this.runBws(['project', 'create', projectName, '--output', 'json']);
    const project = JSON.parse(output);

    return {
      id: project.id,
      name: project.name,
    };
  }

  async deleteProject(projectId: string): Promise<void> {
    await this.runBws(['project', 'delete', projectId]);
  }

  async getSecrets(projectId: string): Promise<SecretValue[]> {
    const output = await this.runBws(['secret', 'list', '--project-id', projectId, '--output', 'json']);
    const secrets = JSON.parse(output);

    return secrets.map((s: any) => ({
      key: s.key,
      value: s.value,
    }));
  }

  async getSecret(projectId: string, key: string): Promise<string | null> {
    try {
      // List secrets and find by key
      const secrets = await this.getSecrets(projectId);
      const secret = secrets.find((s) => s.key === key);
      return secret?.value ?? null;
    } catch {
      return null;
    }
  }

  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    // Check if secret exists
    const existing = await this.getSecret(projectId, key);

    if (existing !== null) {
      // Get secret ID for update
      const output = await this.runBws(['secret', 'list', '--project-id', projectId, '--output', 'json']);
      const secrets = JSON.parse(output);
      const secret = secrets.find((s: any) => s.key === key);

      if (secret) {
        await this.runBws(['secret', 'edit', secret.id, '--value', value]);
        return;
      }
    }

    // Create new secret
    await this.runBws(['secret', 'create', key, value, '--project-id', projectId]);
  }

  async deleteSecret(projectId: string, key: string): Promise<void> {
    const output = await this.runBws(['secret', 'list', '--project-id', projectId, '--output', 'json']);
    const secrets = JSON.parse(output);
    const secret = secrets.find((s: any) => s.key === key);

    if (secret) {
      await this.runBws(['secret', 'delete', secret.id]);
    }
  }

  async initializeTenantSecrets(projectId: string, config: TenantSecretConfig): Promise<void> {
    // Generate all required secrets
    const secrets = generateTenantSecrets();

    // Create all secrets in parallel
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
}
