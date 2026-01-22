import {
  SecretProvider,
  SecretProject,
  SecretValue,
  TenantSecretConfig,
} from './types.js';
import { generateTenantSecrets } from './generator.js';

/**
 * AWS Secrets Manager provider
 *
 * Uses AWS SDK to manage secrets
 * Requires AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, and optionally AWS_REGION
 */
export class AWSSecretsManagerProvider implements SecretProvider {
  readonly name = 'aws';
  private region: string;

  constructor() {
    this.region = process.env.AWS_REGION || 'us-east-1';
  }

  private getCredentials() {
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;

    if (!accessKeyId || !secretAccessKey) {
      throw new Error(
        'AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY environment variables are required'
      );
    }

    return { accessKeyId, secretAccessKey };
  }

  private async makeRequest<T>(
    action: string,
    params: Record<string, any>
  ): Promise<T> {
    const { accessKeyId, secretAccessKey } = this.getCredentials();
    const host = `secretsmanager.${this.region}.amazonaws.com`;
    const endpoint = `https://${host}`;

    const body = JSON.stringify(params);
    const date = new Date();
    const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);

    // Create canonical request for AWS Signature Version 4
    const method = 'POST';
    const canonicalUri = '/';
    const canonicalQuerystring = '';
    const contentType = 'application/x-amz-json-1.1';

    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'X-Amz-Date': amzDate,
      'X-Amz-Target': `secretsmanager.${action}`,
      Host: host,
    };

    // Calculate signature (simplified - in production use aws4 library)
    const crypto = await import('crypto');

    const sign = (key: Buffer, msg: string) => {
      return crypto.createHmac('sha256', key).update(msg, 'utf8').digest();
    };

    const getSignatureKey = (key: string, dateStamp: string, region: string, service: string) => {
      const kDate = sign(Buffer.from('AWS4' + key), dateStamp);
      const kRegion = sign(kDate, region);
      const kService = sign(kRegion, service);
      return sign(kService, 'aws4_request');
    };

    const signedHeaders = Object.keys(headers)
      .map((k) => k.toLowerCase())
      .sort()
      .join(';');

    const canonicalHeaders =
      Object.entries(headers)
        .map(([k, v]) => `${k.toLowerCase()}:${v.trim()}`)
        .sort()
        .join('\n') + '\n';

    const payloadHash = crypto.createHash('sha256').update(body).digest('hex');

    const canonicalRequest = [
      method,
      canonicalUri,
      canonicalQuerystring,
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const algorithm = 'AWS4-HMAC-SHA256';
    const credentialScope = `${dateStamp}/${this.region}/secretsmanager/aws4_request`;
    const stringToSign = [
      algorithm,
      amzDate,
      credentialScope,
      crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');

    const signingKey = getSignatureKey(secretAccessKey, dateStamp, this.region, 'secretsmanager');
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(stringToSign, 'utf8')
      .digest('hex');

    const authorizationHeader =
      `${algorithm} Credential=${accessKeyId}/${credentialScope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const response = await fetch(endpoint, {
      method,
      headers: {
        ...headers,
        Authorization: authorizationHeader,
      },
      body,
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`AWS Secrets Manager error: ${error}`);
    }

    return response.json() as Promise<T>;
  }

  async createProject(tenantId: string, tenantName: string): Promise<SecretProject> {
    // AWS doesn't have "projects" - we use a prefix for secret names
    const prefix = `apex/${tenantName.toLowerCase().replace(/[^a-z0-9]/g, '-')}/${tenantId.slice(0, 8)}`;

    // Create a metadata secret to track this "project"
    await this.makeRequest('CreateSecret', {
      Name: `${prefix}/_metadata`,
      SecretString: JSON.stringify({
        tenantId,
        tenantName,
        createdAt: new Date().toISOString(),
      }),
      Description: `APEX Provisioner metadata for tenant ${tenantName}`,
    });

    return {
      id: prefix,
      name: `apex-${tenantName}`,
    };
  }

  async deleteProject(projectId: string): Promise<void> {
    // List and delete all secrets with this prefix
    const secrets = await this.getSecrets(projectId);

    for (const secret of secrets) {
      await this.makeRequest('DeleteSecret', {
        SecretId: `${projectId}/${secret.key}`,
        ForceDeleteWithoutRecovery: true,
      });
    }

    // Delete metadata secret
    try {
      await this.makeRequest('DeleteSecret', {
        SecretId: `${projectId}/_metadata`,
        ForceDeleteWithoutRecovery: true,
      });
    } catch {
      // Ignore if metadata doesn't exist
    }
  }

  async getSecrets(projectId: string): Promise<SecretValue[]> {
    const result = await this.makeRequest<{ SecretList: { Name: string }[] }>('ListSecrets', {
      Filters: [
        {
          Key: 'name',
          Values: [`${projectId}/`],
        },
      ],
    });

    const secrets: SecretValue[] = [];

    for (const secret of result.SecretList || []) {
      if (secret.Name.endsWith('/_metadata')) continue;

      const key = secret.Name.replace(`${projectId}/`, '');
      const value = await this.getSecret(projectId, key);
      if (value !== null) {
        secrets.push({ key, value });
      }
    }

    return secrets;
  }

  async getSecret(projectId: string, key: string): Promise<string | null> {
    try {
      const result = await this.makeRequest<{ SecretString: string }>('GetSecretValue', {
        SecretId: `${projectId}/${key}`,
      });
      return result.SecretString;
    } catch {
      return null;
    }
  }

  async setSecret(projectId: string, key: string, value: string): Promise<void> {
    const secretId = `${projectId}/${key}`;

    try {
      // Try to update existing secret
      await this.makeRequest('PutSecretValue', {
        SecretId: secretId,
        SecretString: value,
      });
    } catch {
      // Create new secret if it doesn't exist
      await this.makeRequest('CreateSecret', {
        Name: secretId,
        SecretString: value,
        Description: `APEX Provisioner secret: ${key}`,
      });
    }
  }

  async deleteSecret(projectId: string, key: string): Promise<void> {
    await this.makeRequest('DeleteSecret', {
      SecretId: `${projectId}/${key}`,
      ForceDeleteWithoutRecovery: true,
    });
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
