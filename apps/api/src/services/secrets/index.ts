import { SecretProvider } from './types.js';
import { BitwardenProvider } from './bitwarden.js';
import { VaultProvider } from './vault.js';
import { OpenBaoProvider } from './openbao.js';
import { InfisicalProvider } from './infisical.js';
import { AWSSecretsManagerProvider } from './aws.js';
import { AzureKeyVaultProvider } from './azure.js';
import { GCPSecretManagerProvider } from './gcp.js';
import { OnePasswordProvider } from './onepassword.js';
import { DopplerProvider } from './doppler.js';

export * from './types.js';
export * from './generator.js';
export { OpenBaoProvider } from './openbao.js';
export { InfisicalProvider } from './infisical.js';
export { AWSSecretsManagerProvider } from './aws.js';
export { AzureKeyVaultProvider } from './azure.js';
export { GCPSecretManagerProvider } from './gcp.js';
export { OnePasswordProvider } from './onepassword.js';
export { DopplerProvider } from './doppler.js';

/**
 * Factory to get the appropriate secret provider
 */
export function getSecretProvider(providerName: string): SecretProvider {
  switch (providerName.toLowerCase()) {
    case 'bitwarden':
      return new BitwardenProvider();

    case 'vault':
      return new VaultProvider();

    case 'openbao':
      return new OpenBaoProvider();

    case 'infisical':
      return new InfisicalProvider();

    case 'aws':
      return new AWSSecretsManagerProvider();

    case 'azure':
      return new AzureKeyVaultProvider();

    case 'gcp':
      return new GCPSecretManagerProvider();

    case '1password':
      return new OnePasswordProvider();

    case 'doppler':
      return new DopplerProvider();

    default:
      throw new Error(`Unknown secret provider: ${providerName}`);
  }
}

/**
 * Check if a secret provider is available (has required config)
 */
export function isProviderAvailable(providerName: string): boolean {
  switch (providerName.toLowerCase()) {
    case 'bitwarden':
      return !!process.env.BWS_ACCESS_TOKEN;

    case 'vault':
      return !!process.env.VAULT_ADDR && !!process.env.VAULT_TOKEN;

    case 'openbao':
      // OpenBao availability is checked via DB config, not env vars
      // Always return true here; actual config validation happens in OpenBaoService
      return true;

    case 'infisical':
      return !!process.env.INFISICAL_CLIENT_ID && !!process.env.INFISICAL_CLIENT_SECRET;

    case 'aws':
      return !!process.env.AWS_ACCESS_KEY_ID && !!process.env.AWS_SECRET_ACCESS_KEY;

    case 'azure':
      return !!(
        process.env.AZURE_TENANT_ID &&
        process.env.AZURE_CLIENT_ID &&
        process.env.AZURE_CLIENT_SECRET &&
        process.env.AZURE_KEY_VAULT_URL
      );

    case 'gcp':
      return !!(process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.GCP_PROJECT_ID);

    case '1password':
      return !!(
        process.env.OP_SERVICE_ACCOUNT_TOKEN ||
        (process.env.OP_CONNECT_HOST && process.env.OP_CONNECT_TOKEN)
      );

    case 'doppler':
      return !!process.env.DOPPLER_TOKEN;

    default:
      return false;
  }
}

/**
 * List all configured providers
 */
export function getAvailableProviders(): string[] {
  const providers = ['openbao', 'bitwarden', 'vault', 'infisical', 'aws', 'azure', 'gcp', '1password', 'doppler'];
  return providers.filter(isProviderAvailable);
}

/**
 * Get provider display info
 */
export function getProviderInfo(providerName: string): {
  name: string;
  displayName: string;
  description: string;
  requiredEnvVars: string[];
  optionalEnvVars?: string[];
} {
  const providers: Record<string, ReturnType<typeof getProviderInfo>> = {
    openbao: {
      name: 'openbao',
      displayName: 'OpenBao',
      description: 'Store secrets in OpenBao (self-hosted, deployed with platform)',
      requiredEnvVars: [],
    },
    bitwarden: {
      name: 'bitwarden',
      displayName: 'Bitwarden Secrets Manager',
      description: 'Store secrets in Bitwarden Secrets Manager',
      requiredEnvVars: ['BWS_ACCESS_TOKEN'],
    },
    vault: {
      name: 'vault',
      displayName: 'HashiCorp Vault',
      description: 'Store secrets in HashiCorp Vault',
      requiredEnvVars: ['VAULT_ADDR', 'VAULT_TOKEN'],
    },
    infisical: {
      name: 'infisical',
      displayName: 'Infisical',
      description: 'Store secrets in Infisical secrets management platform',
      requiredEnvVars: ['INFISICAL_CLIENT_ID', 'INFISICAL_CLIENT_SECRET'],
      optionalEnvVars: ['INFISICAL_API_URL'],
    },
    aws: {
      name: 'aws',
      displayName: 'AWS Secrets Manager',
      description: 'Store secrets in AWS Secrets Manager',
      requiredEnvVars: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
      optionalEnvVars: ['AWS_REGION'],
    },
    azure: {
      name: 'azure',
      displayName: 'Azure Key Vault',
      description: 'Store secrets in Azure Key Vault',
      requiredEnvVars: ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'AZURE_KEY_VAULT_URL'],
    },
    gcp: {
      name: 'gcp',
      displayName: 'GCP Secret Manager',
      description: 'Store secrets in Google Cloud Secret Manager',
      requiredEnvVars: ['GOOGLE_APPLICATION_CREDENTIALS'],
      optionalEnvVars: ['GCP_PROJECT_ID'],
    },
    '1password': {
      name: '1password',
      displayName: '1Password',
      description: 'Store secrets in 1Password vaults',
      requiredEnvVars: ['OP_SERVICE_ACCOUNT_TOKEN'],
      optionalEnvVars: ['OP_CONNECT_HOST', 'OP_CONNECT_TOKEN'],
    },
    doppler: {
      name: 'doppler',
      displayName: 'Doppler',
      description: 'Store secrets in Doppler SecretOps platform',
      requiredEnvVars: ['DOPPLER_TOKEN'],
      optionalEnvVars: ['DOPPLER_PROJECT'],
    },
  };

  return providers[providerName.toLowerCase()] || {
    name: providerName,
    displayName: providerName,
    description: 'Unknown provider',
    requiredEnvVars: [],
  };
}
