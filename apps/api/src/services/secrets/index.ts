import { SecretProvider } from './types.js';
import { BitwardenProvider } from './bitwarden.js';
import { VaultProvider } from './vault.js';

export * from './types.js';
export * from './generator.js';

/**
 * Factory to get the appropriate secret provider
 */
export function getSecretProvider(providerName: string): SecretProvider {
  switch (providerName.toLowerCase()) {
    case 'bitwarden':
      return new BitwardenProvider();

    case 'vault':
      return new VaultProvider();

    case 'aws':
      throw new Error('AWS Secrets Manager provider not yet implemented');

    case 'azure':
      throw new Error('Azure Key Vault provider not yet implemented');

    case 'gcp':
      throw new Error('GCP Secret Manager provider not yet implemented');

    case '1password':
      throw new Error('1Password provider not yet implemented');

    case 'doppler':
      throw new Error('Doppler provider not yet implemented');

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

    case 'aws':
      return !!process.env.AWS_ACCESS_KEY_ID && !!process.env.AWS_SECRET_ACCESS_KEY;

    case 'azure':
      return !!process.env.AZURE_TENANT_ID && !!process.env.AZURE_CLIENT_ID;

    case 'gcp':
      return !!process.env.GOOGLE_APPLICATION_CREDENTIALS;

    case '1password':
      return !!process.env.OP_SERVICE_ACCOUNT_TOKEN;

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
  const providers = ['bitwarden', 'vault', 'aws', 'azure', 'gcp', '1password', 'doppler'];
  return providers.filter(isProviderAvailable);
}
