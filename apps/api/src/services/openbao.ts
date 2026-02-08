import { getConfigService } from './config.js';

/**
 * OpenBao Configuration
 */
export interface OpenBaoConfig {
  address: string;
  roleId?: string;
  secretId?: string;
  token?: string;
  kvMountPath: string;
  enabled: boolean;
}

/**
 * OpenBao Secret Response
 */
interface OpenBaoSecretResponse {
  data: {
    data: Record<string, unknown>;
    metadata?: {
      created_time: string;
      version: number;
    };
  };
}

/**
 * OpenBao Service for secrets management
 * Alternative to Infisical - both can coexist
 */
export class OpenBaoService {
  private config: OpenBaoConfig | null = null;
  private configLoaded = false;
  private clientToken: string | null = null;
  private tokenExpiry: Date | null = null;

  /**
   * Load OpenBao configuration from database
   */
  async loadConfig(): Promise<OpenBaoConfig | null> {
    if (this.configLoaded) {
      return this.config;
    }

    const configService = getConfigService();

    const enabled = await configService.getConfig<boolean>('openbao.enabled');
    if (!enabled) {
      this.configLoaded = true;
      this.config = null;
      return null;
    }

    const address = await configService.getConfig<string>('openbao.address');
    const roleId = await configService.getConfig<string>('openbao.roleId');
    const secretId = await configService.getConfig<string>('openbao.secretId');
    const token = await configService.getConfig<string>('openbao.token');
    const kvMountPath = await configService.getConfig<string>('openbao.kvMountPath') || 'secret';

    if (!address) {
      this.configLoaded = true;
      this.config = null;
      return null;
    }

    this.config = {
      address,
      roleId: roleId || undefined,
      secretId: secretId || undefined,
      token: token || undefined,
      kvMountPath,
      enabled: true,
    };
    this.configLoaded = true;

    return this.config;
  }

  /**
   * Check if OpenBao is enabled
   */
  async isEnabled(): Promise<boolean> {
    const config = await this.loadConfig();
    return config?.enabled ?? false;
  }

  /**
   * Authenticate with OpenBao using AppRole
   */
  private async authenticate(): Promise<string> {
    const config = await this.loadConfig();
    if (!config) {
      throw new Error('OpenBao not configured');
    }

    // If we have a valid cached token, use it
    if (this.clientToken && this.tokenExpiry && this.tokenExpiry > new Date()) {
      return this.clientToken;
    }

    // If a static token is configured, use it
    if (config.token) {
      this.clientToken = config.token;
      this.tokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // Assume 24h validity
      return this.clientToken;
    }

    // Authenticate with AppRole
    if (!config.roleId || !config.secretId) {
      throw new Error('OpenBao AppRole credentials not configured');
    }

    const response = await fetch(`${config.address}/v1/auth/approle/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role_id: config.roleId,
        secret_id: config.secretId,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenBao authentication failed: ${error}`);
    }

    const data = await response.json();
    this.clientToken = data.auth.client_token;

    // Set expiry (subtract 5 minutes for safety margin)
    const leaseDuration = data.auth.lease_duration || 3600;
    this.tokenExpiry = new Date(Date.now() + (leaseDuration - 300) * 1000);

    return this.clientToken!;
  }

  /**
   * Read a secret from KV v2 secrets engine
   */
  async getSecret<T = Record<string, unknown>>(path: string): Promise<T | null> {
    const config = await this.loadConfig();
    if (!config) {
      return null;
    }

    try {
      const token = await this.authenticate();

      // KV v2 API path structure: /v1/{mount}/data/{path}
      const url = `${config.address}/v1/${config.kvMountPath}/data/${path}`;

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'X-Vault-Token': token,
        },
      });

      if (response.status === 404) {
        return null;
      }

      if (!response.ok) {
        const error = await response.text();
        throw new Error(`Failed to read secret: ${error}`);
      }

      const result: OpenBaoSecretResponse = await response.json();
      return result.data.data as T;
    } catch (error) {
      console.error(`OpenBao getSecret error for path ${path}:`, error);
      return null;
    }
  }

  /**
   * Write a secret to KV v2 secrets engine
   */
  async setSecret(path: string, data: Record<string, unknown>): Promise<void> {
    const config = await this.loadConfig();
    if (!config) {
      throw new Error('OpenBao not configured');
    }

    const token = await this.authenticate();

    // KV v2 API path structure: /v1/{mount}/data/{path}
    const url = `${config.address}/v1/${config.kvMountPath}/data/${path}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'X-Vault-Token': token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ data }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Failed to write secret: ${error}`);
    }
  }

  /**
   * Delete a secret from KV v2 secrets engine
   */
  async deleteSecret(path: string): Promise<void> {
    const config = await this.loadConfig();
    if (!config) {
      throw new Error('OpenBao not configured');
    }

    const token = await this.authenticate();

    // KV v2 metadata delete (permanent)
    const url = `${config.address}/v1/${config.kvMountPath}/metadata/${path}`;

    const response = await fetch(url, {
      method: 'DELETE',
      headers: {
        'X-Vault-Token': token,
      },
    });

    if (!response.ok && response.status !== 404) {
      const error = await response.text();
      throw new Error(`Failed to delete secret: ${error}`);
    }
  }

  /**
   * List secrets at a path
   */
  async listSecrets(path: string): Promise<string[]> {
    const config = await this.loadConfig();
    if (!config) {
      return [];
    }

    try {
      const token = await this.authenticate();

      // KV v2 metadata list
      const url = `${config.address}/v1/${config.kvMountPath}/metadata/${path}?list=true`;

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'X-Vault-Token': token,
        },
      });

      if (response.status === 404) {
        return [];
      }

      if (!response.ok) {
        const error = await response.text();
        throw new Error(`Failed to list secrets: ${error}`);
      }

      const data = await response.json();
      return data.data?.keys || [];
    } catch (error) {
      console.error(`OpenBao listSecrets error for path ${path}:`, error);
      return [];
    }
  }

  /**
   * Test OpenBao connection
   */
  async testConnection(config: { address: string; roleId?: string; secretId?: string; token?: string }): Promise<{ success: boolean; error?: string }> {
    try {
      // Try health endpoint first (unauthenticated)
      const healthResponse = await fetch(`${config.address}/v1/sys/health`);

      // OpenBao returns various status codes for health:
      // 200 = initialized, unsealed, active
      // 429 = unsealed, standby
      // 472 = data recovery mode
      // 473 = performance standby
      // 501 = not initialized
      // 503 = sealed
      const healthStatus = healthResponse.status;

      if (healthStatus === 501) {
        return { success: false, error: 'OpenBao is not initialized' };
      }

      if (healthStatus === 503) {
        return { success: false, error: 'OpenBao is sealed' };
      }

      // Now test authentication
      let token: string;

      if (config.token) {
        token = config.token;
      } else if (config.roleId && config.secretId) {
        const authResponse = await fetch(`${config.address}/v1/auth/approle/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role_id: config.roleId,
            secret_id: config.secretId,
          }),
        });

        if (!authResponse.ok) {
          const error = await authResponse.text();
          return { success: false, error: `Authentication failed: ${error}` };
        }

        const authData = await authResponse.json();
        token = authData.auth.client_token;
      } else {
        return { success: false, error: 'No authentication method provided (token or AppRole)' };
      }

      // Test token validity by looking up self
      const lookupResponse = await fetch(`${config.address}/v1/auth/token/lookup-self`, {
        headers: { 'X-Vault-Token': token },
      });

      if (!lookupResponse.ok) {
        return { success: false, error: 'Token validation failed' };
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
   * Save OpenBao configuration
   */
  async saveConfig(config: Omit<OpenBaoConfig, 'enabled'> & { enabled?: boolean }): Promise<void> {
    const configService = getConfigService();

    await configService.setConfig('openbao.enabled', config.enabled ?? true);
    await configService.setConfig('openbao.address', config.address);
    await configService.setConfig('openbao.kvMountPath', config.kvMountPath || 'secret');

    if (config.roleId) {
      await configService.setConfig('openbao.roleId', config.roleId, true);
    }
    if (config.secretId) {
      await configService.setConfig('openbao.secretId', config.secretId, true);
    }
    if (config.token) {
      await configService.setConfig('openbao.token', config.token, true);
    }

    // Invalidate cache
    this.configLoaded = false;
    this.config = null;
    this.clientToken = null;
    this.tokenExpiry = null;
  }

  /**
   * Clear configuration cache
   */
  clearCache(): void {
    this.configLoaded = false;
    this.config = null;
    this.clientToken = null;
    this.tokenExpiry = null;
  }
}

// Singleton instance
let openBaoService: OpenBaoService | null = null;

export function getOpenBaoService(): OpenBaoService {
  if (!openBaoService) {
    openBaoService = new OpenBaoService();
  }
  return openBaoService;
}
