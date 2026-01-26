import { prisma } from '../index.js';
import crypto from 'crypto';

// Encryption key - REQUIRED in production
const isProduction = process.env.NODE_ENV === 'production';
const envKey = process.env.CONFIG_ENCRYPTION_KEY;

if (isProduction && !envKey) {
  throw new Error(
    'CONFIG_ENCRYPTION_KEY environment variable is required in production. ' +
    'Generate a secure 32+ character key for encrypting sensitive configuration.'
  );
}

if (!envKey) {
  console.warn(
    '⚠️  WARNING: CONFIG_ENCRYPTION_KEY not set. Using default key for development only. ' +
    'DO NOT use this in production!'
  );
}

const ENCRYPTION_KEY = envKey || 'apex-provisioner-dev-key-32bytes!';

/**
 * Encrypt a value using AES-256-GCM
 */
function encrypt(text: string): string {
  const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

/**
 * Decrypt a value using AES-256-GCM
 */
function decrypt(encryptedText: string): string {
  const [ivHex, authTagHex, encrypted] = encryptedText.split(':');

  const key = crypto.scryptSync(ENCRYPTION_KEY, 'salt', 32);
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

export interface SetupStatus {
  isComplete: boolean;
  currentStep: 'welcome' | 'infisical' | 'proxmox' | 'email' | 'admin' | 'complete';
  completedSteps: string[];
  providers: {
    infisical: boolean;
    proxmox: boolean;
    email: boolean;
  };
  hasAdmin: boolean;
}

export interface TestResult {
  success: boolean;
  error?: string;
}

export interface InfisicalTestConfig {
  clientId: string;
  clientSecret: string;
  siteUrl: string;
}

export interface ProxmoxTestConfig {
  endpoint: string;
  apiToken: string;
  node?: string;
}

export interface SmtpTestConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
  secure?: boolean;
}

/**
 * Service for managing system-wide configuration
 */
export class ConfigService {
  /**
   * Get a configuration value by key
   */
  async getConfig<T = any>(key: string): Promise<T | null> {
    const config = await prisma.systemConfig.findUnique({
      where: { key },
    });

    if (!config) {
      return null;
    }

    let value = config.value;

    // Decrypt if encrypted
    if (config.encrypted) {
      try {
        value = decrypt(value);
      } catch (error) {
        console.error(`Failed to decrypt config key: ${key}`, error);
        return null;
      }
    }

    // Parse JSON
    try {
      return JSON.parse(value) as T;
    } catch {
      return value as T;
    }
  }

  /**
   * Set a configuration value
   */
  async setConfig(key: string, value: any, encrypted = false): Promise<void> {
    let stringValue = typeof value === 'string' ? value : JSON.stringify(value);

    if (encrypted) {
      stringValue = encrypt(stringValue);
    }

    await prisma.systemConfig.upsert({
      where: { key },
      update: {
        value: stringValue,
        encrypted,
      },
      create: {
        key,
        value: stringValue,
        encrypted,
      },
    });
  }

  /**
   * Delete a configuration value
   */
  async deleteConfig(key: string): Promise<void> {
    await prisma.systemConfig.delete({
      where: { key },
    }).catch(() => {
      // Ignore if not found
    });
  }

  /**
   * Check if setup is complete
   */
  async isSetupComplete(): Promise<boolean> {
    const complete = await this.getConfig<boolean>('setup.complete');
    return complete === true;
  }

  /**
   * Get setup status
   */
  async getSetupStatus(): Promise<SetupStatus> {
    const isComplete = await this.isSetupComplete();
    const completedSteps = (await this.getConfig<string[]>('setup.completedSteps')) || [];

    // Check provider configurations
    const infisicalConfigured = !!(await this.getConfig('infisical.clientId'));
    const proxmoxConfigured = !!(await this.getConfig('proxmox.endpoint'));
    const emailConfigured = !!(await this.getConfig('smtp.host'));

    // Check if admin exists
    const adminCount = await prisma.user.count({
      where: { role: 'ADMIN' },
    });
    const hasAdmin = adminCount > 0;

    // Determine current step
    let currentStep: SetupStatus['currentStep'] = 'welcome';

    if (isComplete) {
      currentStep = 'complete';
    } else if (!completedSteps.includes('welcome')) {
      currentStep = 'welcome';
    } else if (!completedSteps.includes('infisical')) {
      currentStep = 'infisical';
    } else if (!completedSteps.includes('proxmox')) {
      currentStep = 'proxmox';
    } else if (!completedSteps.includes('email')) {
      currentStep = 'email';
    } else if (!completedSteps.includes('admin')) {
      currentStep = 'admin';
    } else {
      currentStep = 'complete';
    }

    return {
      isComplete,
      currentStep,
      completedSteps,
      providers: {
        infisical: infisicalConfigured,
        proxmox: proxmoxConfigured,
        email: emailConfigured,
      },
      hasAdmin,
    };
  }

  /**
   * Mark a setup step as complete
   */
  async markStepComplete(step: string): Promise<void> {
    const completedSteps = (await this.getConfig<string[]>('setup.completedSteps')) || [];

    if (!completedSteps.includes(step)) {
      completedSteps.push(step);
      await this.setConfig('setup.completedSteps', completedSteps);
    }
  }

  /**
   * Mark setup as complete
   */
  async completeSetup(): Promise<void> {
    await this.setConfig('setup.complete', true);
  }

  /**
   * Test Infisical connection
   */
  async testInfisicalConnection(config: InfisicalTestConfig): Promise<TestResult> {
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
   * Test Proxmox connection
   */
  async testProxmoxConnection(config: ProxmoxTestConfig): Promise<TestResult> {
    try {
      // Parse API token: user@realm!tokenid=secret
      const [tokenId, tokenSecret] = config.apiToken.split('=');

      if (!tokenId || !tokenSecret) {
        return { success: false, error: 'Invalid API token format. Expected: user@realm!tokenid=secret' };
      }

      // Use undici for requests with self-signed cert support
      const { fetch: undiciFetch, Agent } = await import('undici');
      const agent = new Agent({
        connect: {
          rejectUnauthorized: false, // Allow self-signed certs
        },
      });

      const response = await undiciFetch(`${config.endpoint}/api2/json/version`, {
        method: 'GET',
        headers: {
          Authorization: `PVEAPIToken=${tokenId}=${tokenSecret}`,
        },
        dispatcher: agent,
      });

      if (!response.ok) {
        const error = await response.text();
        return { success: false, error: `API request failed: ${error}` };
      }

      const data = await response.json();

      // If node specified, verify it exists
      if (config.node) {
        const nodesResponse = await undiciFetch(`${config.endpoint}/api2/json/nodes`, {
          method: 'GET',
          headers: {
            Authorization: `PVEAPIToken=${tokenId}=${tokenSecret}`,
          },
          dispatcher: agent,
        });

        if (nodesResponse.ok) {
          const nodesData = await nodesResponse.json() as { data?: { node: string }[] };
          const nodeExists = nodesData.data?.some((n) => n.node === config.node);

          if (!nodeExists) {
            return { success: false, error: `Node '${config.node}' not found` };
          }
        }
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
   * Test SMTP connection
   */
  async testSmtpConnection(config: SmtpTestConfig): Promise<TestResult> {
    try {
      // Dynamic import for nodemailer
      const nodemailer = await import('nodemailer');

      const transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure ?? config.port === 465,
        auth: {
          user: config.user,
          pass: config.password,
        },
      });

      // Verify connection
      await transporter.verify();

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'SMTP connection failed',
      };
    }
  }

  /**
   * Save Infisical configuration
   */
  async saveInfisicalConfig(config: InfisicalTestConfig): Promise<void> {
    await this.setConfig('infisical.clientId', config.clientId, true);
    await this.setConfig('infisical.clientSecret', config.clientSecret, true);
    await this.setConfig('infisical.siteUrl', config.siteUrl);
  }

  /**
   * Save Proxmox configuration
   */
  async saveProxmoxConfig(config: ProxmoxTestConfig): Promise<void> {
    await this.setConfig('proxmox.endpoint', config.endpoint);
    await this.setConfig('proxmox.apiToken', config.apiToken, true);
    if (config.node) {
      await this.setConfig('proxmox.defaultNode', config.node);
    }
  }

  /**
   * Save SMTP configuration
   */
  async saveSmtpConfig(config: SmtpTestConfig): Promise<void> {
    await this.setConfig('smtp.host', config.host);
    await this.setConfig('smtp.port', config.port);
    await this.setConfig('smtp.user', config.user);
    await this.setConfig('smtp.password', config.password, true);
    await this.setConfig('smtp.from', config.from);
    await this.setConfig('smtp.secure', config.secure ?? false);
  }

  /**
   * Get all configuration (for admin view, masks sensitive values)
   */
  async getAllConfig(): Promise<Record<string, any>> {
    const configs = await prisma.systemConfig.findMany();

    const result: Record<string, any> = {};

    for (const config of configs) {
      if (config.encrypted) {
        // Mask encrypted values
        result[config.key] = '********';
      } else {
        try {
          result[config.key] = JSON.parse(config.value);
        } catch {
          result[config.key] = config.value;
        }
      }
    }

    return result;
  }
}

// Singleton instance
let configService: ConfigService | null = null;

export function getConfigService(): ConfigService {
  if (!configService) {
    configService = new ConfigService();
  }
  return configService;
}
