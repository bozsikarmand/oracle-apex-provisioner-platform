import crypto from 'crypto';

/**
 * Generate a secure random password
 */
export function generatePassword(length = 24): string {
  const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
  const bytes = crypto.randomBytes(length);
  let password = '';

  for (let i = 0; i < length; i++) {
    password += charset[bytes[i] % charset.length];
  }

  return password;
}

/**
 * Generate an Oracle-compatible password
 * Oracle has specific requirements:
 * - At least one uppercase letter
 * - At least one lowercase letter
 * - At least one digit
 * - 12-30 characters
 * - Cannot start with a digit
 * - Limited special characters
 */
export function generateOraclePassword(length = 20): string {
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const digits = '0123456789';
  const special = '_#';
  const all = lower + upper + digits + special;

  // Ensure we meet requirements
  let password = '';
  password += upper[crypto.randomInt(upper.length)]; // Start with uppercase
  password += lower[crypto.randomInt(lower.length)];
  password += digits[crypto.randomInt(digits.length)];
  password += special[crypto.randomInt(special.length)];

  // Fill the rest
  const bytes = crypto.randomBytes(length - 4);
  for (let i = 0; i < length - 4; i++) {
    password += all[bytes[i] % all.length];
  }

  // Shuffle (but keep first char as letter)
  const firstChar = password[0];
  const rest = password
    .slice(1)
    .split('')
    .sort(() => crypto.randomInt(3) - 1)
    .join('');

  return firstChar + rest;
}

/**
 * Generate all required secrets for a tenant
 */
export function generateTenantSecrets(): Record<string, string> {
  return {
    oracle_sys_password: generateOraclePassword(20),
    apex_admin_password: generateOraclePassword(20),
    apex_public_user_password: generateOraclePassword(20),
    ords_public_user_password: generateOraclePassword(20),
    root_password: generatePassword(24),
  };
}
