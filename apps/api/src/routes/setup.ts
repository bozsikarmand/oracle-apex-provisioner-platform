import { Router, Request, Response } from 'express';
import { z } from 'zod';
import argon2 from 'argon2';
import { prisma } from '../index.js';
import {
  getConfigService,
  InfisicalTestConfig,
  ProxmoxTestConfig,
  SmtpTestConfig,
} from '../services/config.js';
import { authenticate, AuthenticatedRequest, requireAdmin } from '../middleware/auth.js';
import { getOpenBaoService } from '../services/openbao.js';
import { getOidcService } from '../services/oidc.js';

const router: Router = Router();

// Schemas
const infisicalConfigSchema = z.object({
  clientId: z.string().min(1, 'Client ID is required'),
  clientSecret: z.string().min(1, 'Client Secret is required'),
  siteUrl: z.string().url().default('https://app.infisical.com'),
});

const proxmoxConfigSchema = z.object({
  endpoint: z.string().url('Invalid endpoint URL'),
  apiToken: z.string().min(1, 'API Token is required'),
  node: z.string().optional(),
});

const smtpConfigSchema = z.object({
  host: z.string().min(1, 'SMTP host is required'),
  port: z.number().int().min(1).max(65535),
  user: z.string().min(1, 'SMTP user is required'),
  password: z.string().min(1, 'SMTP password is required'),
  from: z.string().email('Invalid from email'),
  secure: z.boolean().optional(),
});

const adminSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const openBaoConfigSchema = z.object({
  address: z.string().url('Invalid OpenBao address'),
  roleId: z.string().min(1, 'Role ID is required'),
  secretId: z.string().min(1, 'Secret ID is required'),
  mountPath: z.string().default('secret'),
  basePath: z.string().default('apex-provisioner'),
});

const oidcConfigSchema = z.object({
  issuerUrl: z.string().url('Invalid issuer URL'),
  clientId: z.string().min(1, 'Client ID is required'),
  clientSecret: z.string().optional(),
});

const secretsProviderSchema = z.object({
  provider: z.enum(['infisical', 'openbao']),
});

const authProviderSchema = z.object({
  provider: z.enum(['local', 'oidc']),
});

/**
 * GET /api/setup/status
 * Get setup status (public - no auth required)
 */
router.get('/status', async (_req: Request, res: Response) => {
  try {
    const configService = getConfigService();
    const status = await configService.getSetupStatus();
    res.json(status);
  } catch (error) {
    console.error('Failed to get setup status:', error);
    res.status(500).json({ error: 'Failed to get setup status' });
  }
});

/**
 * POST /api/setup/welcome
 * Mark welcome step as complete
 */
router.post('/welcome', async (_req: Request, res: Response) => {
  try {
    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    await configService.markStepComplete('welcome');
    const status = await configService.getSetupStatus();

    res.json({ success: true, status });
  } catch (error) {
    console.error('Failed to complete welcome step:', error);
    res.status(500).json({ error: 'Failed to complete welcome step' });
  }
});

/**
 * POST /api/setup/infisical/test
 * Test Infisical connection
 */
router.post('/infisical/test', async (req: Request, res: Response) => {
  try {
    const parsed = infisicalConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();
    const result = await configService.testInfisicalConnection(parsed.data as InfisicalTestConfig);

    res.json(result);
  } catch (error) {
    console.error('Failed to test Infisical connection:', error);
    res.status(500).json({ success: false, error: 'Connection test failed' });
  }
});

/**
 * POST /api/setup/infisical
 * Save Infisical configuration
 */
router.post('/infisical', async (req: Request, res: Response) => {
  try {
    const parsed = infisicalConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    // Test connection first
    const testResult = await configService.testInfisicalConnection(parsed.data as InfisicalTestConfig);
    if (!testResult.success) {
      return res.status(400).json({ error: testResult.error || 'Connection test failed' });
    }

    // Save configuration
    await configService.saveInfisicalConfig(parsed.data as InfisicalTestConfig);
    await configService.setConfig('secrets.provider', 'infisical');
    await configService.markStepComplete('infisical');
    await configService.markStepComplete('secrets');

    const status = await configService.getSetupStatus();
    res.json({ success: true, status });
  } catch (error) {
    console.error('Failed to save Infisical configuration:', error);
    res.status(500).json({ error: 'Failed to save configuration' });
  }
});

/**
 * POST /api/setup/secrets-provider
 * Select secrets provider (Infisical or OpenBao)
 */
router.post('/secrets-provider', async (req: Request, res: Response) => {
  try {
    const parsed = secretsProviderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    await configService.setConfig('secrets.provider', parsed.data.provider);
    const status = await configService.getSetupStatus();

    res.json({ success: true, provider: parsed.data.provider, status });
  } catch (error) {
    console.error('Failed to set secrets provider:', error);
    res.status(500).json({ error: 'Failed to set secrets provider' });
  }
});

/**
 * GET /api/setup/secrets-provider
 * Get selected secrets provider
 */
router.get('/secrets-provider', async (_req: Request, res: Response) => {
  try {
    const configService = getConfigService();
    const provider = await configService.getConfig<string>('secrets.provider');
    res.json({ provider: provider || 'infisical' });
  } catch (error) {
    console.error('Failed to get secrets provider:', error);
    res.status(500).json({ error: 'Failed to get secrets provider' });
  }
});

/**
 * POST /api/setup/openbao/test
 * Test OpenBao connection
 */
router.post('/openbao/test', async (req: Request, res: Response) => {
  try {
    const parsed = openBaoConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const openBaoService = getOpenBaoService();
    const result = await openBaoService.testConnection(parsed.data);

    res.json(result);
  } catch (error) {
    console.error('Failed to test OpenBao connection:', error);
    res.status(500).json({ success: false, error: 'Connection test failed' });
  }
});

/**
 * POST /api/setup/openbao
 * Save OpenBao configuration
 */
router.post('/openbao', async (req: Request, res: Response) => {
  try {
    const parsed = openBaoConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    // Test connection first
    const openBaoService = getOpenBaoService();
    const testResult = await openBaoService.testConnection(parsed.data);
    if (!testResult.success) {
      return res.status(400).json({ error: testResult.error || 'Connection test failed' });
    }

    // Save configuration
    await configService.setConfig('openbao.address', parsed.data.address);
    await configService.setConfig('openbao.roleId', parsed.data.roleId, true);
    await configService.setConfig('openbao.secretId', parsed.data.secretId, true);
    await configService.setConfig('openbao.mountPath', parsed.data.mountPath);
    await configService.setConfig('openbao.basePath', parsed.data.basePath);
    await configService.setConfig('secrets.provider', 'openbao');
    await configService.markStepComplete('secrets');

    const status = await configService.getSetupStatus();
    res.json({ success: true, status });
  } catch (error) {
    console.error('Failed to save OpenBao configuration:', error);
    res.status(500).json({ error: 'Failed to save configuration' });
  }
});

/**
 * POST /api/setup/auth-provider
 * Select auth provider (local or OIDC)
 */
router.post('/auth-provider', async (req: Request, res: Response) => {
  try {
    const parsed = authProviderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    await configService.setConfig('auth.provider', parsed.data.provider);

    // If local only, mark OIDC step as complete (skipped)
    if (parsed.data.provider === 'local') {
      await configService.markStepComplete('oidc');
    }

    const status = await configService.getSetupStatus();
    res.json({ success: true, provider: parsed.data.provider, status });
  } catch (error) {
    console.error('Failed to set auth provider:', error);
    res.status(500).json({ error: 'Failed to set auth provider' });
  }
});

/**
 * GET /api/setup/auth-provider
 * Get selected auth provider
 */
router.get('/auth-provider', async (_req: Request, res: Response) => {
  try {
    const configService = getConfigService();
    const provider = await configService.getConfig<string>('auth.provider');
    res.json({ provider: provider || 'local' });
  } catch (error) {
    console.error('Failed to get auth provider:', error);
    res.status(500).json({ error: 'Failed to get auth provider' });
  }
});

/**
 * POST /api/setup/oidc/test
 * Test OIDC connection
 */
router.post('/oidc/test', async (req: Request, res: Response) => {
  try {
    const parsed = oidcConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const oidcService = getOidcService();
    const result = await oidcService.testConnection(parsed.data.issuerUrl);

    res.json(result);
  } catch (error) {
    console.error('Failed to test OIDC connection:', error);
    res.status(500).json({ success: false, error: 'Connection test failed' });
  }
});

/**
 * POST /api/setup/oidc
 * Save OIDC configuration
 */
router.post('/oidc', async (req: Request, res: Response) => {
  try {
    const parsed = oidcConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    // Test connection first
    const oidcService = getOidcService();
    const testResult = await oidcService.testConnection(parsed.data.issuerUrl);
    if (!testResult.success) {
      return res.status(400).json({ error: testResult.error || 'Connection test failed' });
    }

    // Save configuration
    await oidcService.saveConfig({
      issuerUrl: parsed.data.issuerUrl,
      clientId: parsed.data.clientId,
      clientSecret: parsed.data.clientSecret,
      enabled: true,
    });
    await configService.setConfig('auth.provider', 'oidc');
    await configService.markStepComplete('oidc');

    const status = await configService.getSetupStatus();
    res.json({ success: true, status });
  } catch (error) {
    console.error('Failed to save OIDC configuration:', error);
    res.status(500).json({ error: 'Failed to save configuration' });
  }
});

/**
 * POST /api/setup/proxmox/test
 * Test Proxmox connection
 */
router.post('/proxmox/test', async (req: Request, res: Response) => {
  try {
    const parsed = proxmoxConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();
    const result = await configService.testProxmoxConnection(parsed.data as ProxmoxTestConfig);

    res.json(result);
  } catch (error) {
    console.error('Failed to test Proxmox connection:', error);
    res.status(500).json({ success: false, error: 'Connection test failed' });
  }
});

/**
 * POST /api/setup/proxmox
 * Save Proxmox configuration
 */
router.post('/proxmox', async (req: Request, res: Response) => {
  try {
    const parsed = proxmoxConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    // Test connection first
    const testResult = await configService.testProxmoxConnection(parsed.data as ProxmoxTestConfig);
    if (!testResult.success) {
      return res.status(400).json({ error: testResult.error || 'Connection test failed' });
    }

    // Save configuration
    await configService.saveProxmoxConfig(parsed.data as ProxmoxTestConfig);
    await configService.markStepComplete('proxmox');

    const status = await configService.getSetupStatus();
    res.json({ success: true, status });
  } catch (error) {
    console.error('Failed to save Proxmox configuration:', error);
    res.status(500).json({ error: 'Failed to save configuration' });
  }
});

/**
 * POST /api/setup/email/test
 * Test SMTP connection
 */
router.post('/email/test', async (req: Request, res: Response) => {
  try {
    const parsed = smtpConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();
    const result = await configService.testSmtpConnection(parsed.data as SmtpTestConfig);

    res.json(result);
  } catch (error) {
    console.error('Failed to test SMTP connection:', error);
    res.status(500).json({ success: false, error: 'Connection test failed' });
  }
});

/**
 * POST /api/setup/email
 * Save SMTP configuration
 */
router.post('/email', async (req: Request, res: Response) => {
  try {
    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    // Email is optional - if no body or skip flag, just mark step complete
    if (!req.body || Object.keys(req.body).length === 0 || req.body.skip) {
      await configService.markStepComplete('email');
      const status = await configService.getSetupStatus();
      return res.json({ success: true, skipped: true, status });
    }

    const parsed = smtpConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    // Test connection first
    const testResult = await configService.testSmtpConnection(parsed.data as SmtpTestConfig);
    if (!testResult.success) {
      return res.status(400).json({ error: testResult.error || 'Connection test failed' });
    }

    // Save configuration
    await configService.saveSmtpConfig(parsed.data as SmtpTestConfig);
    await configService.markStepComplete('email');

    const status = await configService.getSetupStatus();
    res.json({ success: true, status });
  } catch (error) {
    console.error('Failed to save SMTP configuration:', error);
    res.status(500).json({ error: 'Failed to save configuration' });
  }
});

/**
 * POST /api/setup/admin
 * Create admin account
 */
router.post('/admin', async (req: Request, res: Response) => {
  try {
    const parsed = adminSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0].message });
    }

    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    const { name, email, password } = parsed.data;

    // Check if admin already exists
    const existingAdmin = await prisma.user.findFirst({
      where: { role: 'ADMIN' },
    });

    if (existingAdmin) {
      return res.status(400).json({ error: 'Admin user already exists' });
    }

    // Check if email is already in use
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      return res.status(400).json({ error: 'Email is already in use' });
    }

    // Hash password
    const hashedPassword = await argon2.hash(password);

    // Create admin user
    await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        role: 'ADMIN',
        isActive: true,
      },
    });

    await configService.markStepComplete('admin');

    const status = await configService.getSetupStatus();
    res.json({ success: true, status });
  } catch (error) {
    console.error('Failed to create admin user:', error);
    res.status(500).json({ error: 'Failed to create admin user' });
  }
});

/**
 * POST /api/setup/complete
 * Complete setup
 */
router.post('/complete', async (_req: Request, res: Response) => {
  try {
    const configService = getConfigService();

    // Check if setup is already complete
    const isComplete = await configService.isSetupComplete();
    if (isComplete) {
      return res.status(400).json({ error: 'Setup is already complete' });
    }

    // Verify required steps are complete
    const status = await configService.getSetupStatus();
    // Secrets can be configured via infisical OR openbao (secrets step)
    const hasSecrets = status.completedSteps.includes('infisical') || status.completedSteps.includes('secrets');
    const requiredSteps = ['welcome', 'proxmox', 'admin'];
    const missingSteps = requiredSteps.filter((step) => !status.completedSteps.includes(step));

    if (!hasSecrets) {
      missingSteps.push('secrets (Infisical or OpenBao)');
    }

    if (missingSteps.length > 0) {
      return res.status(400).json({
        error: `Missing required steps: ${missingSteps.join(', ')}`,
      });
    }

    // Mark setup as complete
    await configService.completeSetup();

    // Log audit event
    await prisma.auditLog.create({
      data: {
        action: 'SETUP_COMPLETED',
        resource: 'system',
        details: { completedSteps: status.completedSteps },
        success: true,
      },
    });

    const finalStatus = await configService.getSetupStatus();
    res.json({ success: true, status: finalStatus });
  } catch (error) {
    console.error('Failed to complete setup:', error);
    res.status(500).json({ error: 'Failed to complete setup' });
  }
});

/**
 * GET /api/setup/config
 * Get current configuration (admin only)
 */
router.get('/config', authenticate, requireAdmin, async (_req: Request, res: Response) => {
  try {
    const configService = getConfigService();
    const config = await configService.getAllConfig();
    res.json(config);
  } catch (error) {
    console.error('Failed to get configuration:', error);
    res.status(500).json({ error: 'Failed to get configuration' });
  }
});

export { router as setupRouter };
