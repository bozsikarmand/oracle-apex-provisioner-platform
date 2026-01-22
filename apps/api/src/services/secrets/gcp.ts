import * as fs from 'fs';
import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
} from './types.js';
import { generateTenantSecrets } from './generator.js';

interface GCPCredentials {
  type: string;
  project_id: string;
  private_key_id: string;
  private_key: string;
  client_email: string;
  client_id: string;
  auth_uri: string;
  token_uri: string;
}

/**
 * GCP Secret Manager provider
 *
 * Uses GCP REST API to manage secrets
 * Requires GOOGLE_APPLICATION_CREDENTIALS or GCP_PROJECT_ID with default credentials
 */
export class GCPSecretManagerProvider implements SecretProvider {
  readonly name = 'gcp';
  private accessToken: string | null = null;
  private tokenExpiry: number = 0;
  private credentials: GCPCredentials | null = null;
  private projectId: string | null = null;

  private getCredentials(): GCPCredentials {
    if (this.credentials) {
      return this.credentials;
    }

    const credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;

    if (credentialsPath) {
      try {
        const content = fs.readFileSync(credentialsPath, 'utf-8');
        this.credentials = JSON.parse(content);
        this.projectId = this.credentials!.project_id;
        return this.credentials!;
      } catch (error) {
        throw new Error(`Failed to read GCP credentials: ${error}`);
      }
    }

    // Check for explicit project ID and assume default credentials
    const projectId = process.env.GCP_PROJECT_ID;
    if (projectId) {
      this.projectId = projectId;
      // Will use metadata service for token
      return {} as GCPCredentials;
    }

    throw new Error(
      'GOOGLE_APPLICATION_CREDENTIALS or GCP_PROJECT_ID environment variable is required'
    );
  }

  private async getAccessToken(): Promise<string> {
    // Return cached token if still valid
    if (this.accessToken && Date.now() < this.tokenExpiry - 60000) {
      return this.accessToken;
    }

    const creds = this.getCredentials();

    // If we have service account credentials, generate JWT and exchange for access token
    if (creds.private_key) {
      const jwt = await this.createJWT(creds);
      const tokenResponse = await fetch(creds.token_uri, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: jwt,
        }),
      });

      if (!tokenResponse.ok) {
        const error = await tokenResponse.text();
        throw new Error(`GCP authentication failed: ${error}`);
      }

      const data = await tokenResponse.json();
      this.accessToken = data.access_token;
      this.tokenExpiry = Date.now() + (data.expires_in || 3600) * 1000;
      return this.accessToken!;
    }

    // Try metadata service (for GCP environment)
    const metadataResponse = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: {
          'Metadata-Flavor': 'Google',
        },
      }
    );

    if (metadataResponse.ok) {
      const data = await metadataResponse.json();
      this.accessToken = data.access_token;
      this.tokenExpiry = Date.now() + (data.expires_in || 3600) * 1000;
      return this.accessToken!;
    }

    throw new Error('Failed to obtain GCP access token');
  }

  private async createJWT(creds: GCPCredentials): Promise<string> {
    const crypto = await import('crypto');

    const header = {
      alg: 'RS256',
      typ: 'JWT',
    };

    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: creds.client_email,
      sub: creds.client_email,
      aud: creds.token_uri,
      iat: now,
      exp: now + 3600,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
    };

    const base64Header = Buffer.from(JSON.stringify(header)).toString('base64url');
    const base64Payload = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signInput = `${base64Header}.${base64Payload}`;

    const sign = crypto.createSign('RSA-SHA256');
    sign.update(signInput);
    const signature = sign.sign(creds.private_key, 'base64url');

    return `${signInput}.${signature}`;
  }

  private getProjectId(): string {
    if (!this.projectId) {
      this.getCredentials();
    }
    return this.projectId!;
  }

  private async makeRequest<T>(
    method: string,
    path: string,
    body?: any
  ): Promise<T> {
    const token = await this.getAccessToken();
    const baseUrl = 'https://secretmanager.googleapis.com/v1';

    const response = await fetch(`${baseUrl}${path}`, {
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
      throw new Error(`GCP Secret Manager error: ${error}`);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return response.json() as Promise<T>;
  }

  private formatSecretId(projectId: string, key: string): string {
    // GCP secret IDs can only contain alphanumeric, hyphens, and underscores
    const sanitized = `${projectId}_${key}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    return sanitized;
  }

  async createProject(tenantId: string, tenantName: string): Promise<SecretProject> {
    // GCP doesn't have "projects" for secrets - we use a prefix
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
    const secrets = await this.getSecrets(projectId);

    for (const secret of secrets) {
      await this.deleteSecret(projectId, secret.key);
    }

    try {
      await this.deleteSecret(projectId, '_metadata');
    } catch {
      // Ignore if metadata doesn't exist
    }
  }

  async getSecrets(projectId: string): Promise<SecretValue[]> {
    const gcpProjectId = this.getProjectId();
    const prefix = this.formatSecretId(projectId, '');

    const result = await this.makeRequest<{ secrets: { name: string }[] }>(
      'GET',
      `/projects/${gcpProjectId}/secrets`
    );

    if (!result?.secrets) return [];

    const secrets: SecretValue[] = [];

    for (const secret of result.secrets) {
      const name = secret.name.split('/').pop() || '';

      if (name.startsWith(prefix) && !name.endsWith('_metadata')) {
        const key = name.replace(`${prefix}`, '').replace(/^_/, '');
        const value = await this.getSecret(projectId, key);
        if (value !== null) {
          secrets.push({ key, value });
        }
      }
    }

    return secrets;
  }

  async getSecret(projectId: string, key: string): Promise<string | null> {
    const gcpProjectId = this.getProjectId();
    const secretId = this.formatSecretId(projectId, key);

    try {
      const result = await this.makeRequest<{ payload: { data: string } }>(
        'GET',
        `/projects/${gcpProjectId}/secrets/${secretId}/versions/latest:access`
      );

      if (result?.payload?.data) {
        return Buffer.from(result.payload.data, 'base64').toString('utf-8');
      }
      return null;
    } catch {
      return null;
    }
  }

  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    const gcpProjectId = this.getProjectId();
    const secretId = this.formatSecretId(projectId, key);

    // Try to create the secret first
    try {
      await this.makeRequest('POST', `/projects/${gcpProjectId}/secrets`, {
        secretId,
        replication: {
          automatic: {},
        },
        labels: {
          'managed-by': 'apex-provisioner',
          'project-id': projectId,
        },
      });
    } catch {
      // Secret might already exist, which is fine
    }

    // Add new version
    await this.makeRequest(
      'POST',
      `/projects/${gcpProjectId}/secrets/${secretId}:addVersion`,
      {
        payload: {
          data: Buffer.from(value).toString('base64'),
        },
      }
    );
  }

  async deleteSecret(projectId: string, key: string): Promise<void> {
    const gcpProjectId = this.getProjectId();
    const secretId = this.formatSecretId(projectId, key);

    await this.makeRequest('DELETE', `/projects/${gcpProjectId}/secrets/${secretId}`);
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
