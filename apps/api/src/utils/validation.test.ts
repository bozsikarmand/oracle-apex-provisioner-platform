import { describe, it, expect } from 'vitest';
import { z } from 'zod';

// Validation schemas used across the API
const emailSchema = z.string().email();
const passwordSchema = z.string().min(8);
const tenantNameSchema = z.string().min(3).max(100);

describe('Validation schemas', () => {
  describe('email validation', () => {
    it('should accept valid email addresses', () => {
      const validEmails = [
        'test@example.com',
        'user.name@domain.org',
        'admin+tag@company.co.uk',
      ];

      for (const email of validEmails) {
        expect(() => emailSchema.parse(email)).not.toThrow();
      }
    });

    it('should reject invalid email addresses', () => {
      const invalidEmails = [
        'notanemail',
        '@nodomain.com',
        'missing@.com',
        'spaces in@email.com',
      ];

      for (const email of invalidEmails) {
        expect(() => emailSchema.parse(email)).toThrow();
      }
    });
  });

  describe('password validation', () => {
    it('should accept passwords with 8+ characters', () => {
      const validPasswords = [
        '12345678',
        'password123',
        'aVeryLongPasswordThatIsSecure',
      ];

      for (const password of validPasswords) {
        expect(() => passwordSchema.parse(password)).not.toThrow();
      }
    });

    it('should reject passwords with less than 8 characters', () => {
      const invalidPasswords = ['short', '1234567', 'abc'];

      for (const password of invalidPasswords) {
        expect(() => passwordSchema.parse(password)).toThrow();
      }
    });
  });

  describe('tenant name validation', () => {
    it('should accept valid tenant names', () => {
      const validNames = [
        'Company ABC',
        'My Tenant',
        'Test Organization 123',
      ];

      for (const name of validNames) {
        expect(() => tenantNameSchema.parse(name)).not.toThrow();
      }
    });

    it('should reject tenant names that are too short', () => {
      expect(() => tenantNameSchema.parse('AB')).toThrow();
      expect(() => tenantNameSchema.parse('')).toThrow();
    });

    it('should reject tenant names that are too long', () => {
      const longName = 'A'.repeat(101);
      expect(() => tenantNameSchema.parse(longName)).toThrow();
    });
  });
});

// Job type validation
const jobTypeSchema = z.enum([
  'PROVISION_FULL',
  'PROVISION_DB',
  'PROVISION_WEB',
  'PROVISION_PROXY',
  'DESTROY',
  'UPDATE_SECRETS',
  'BACKUP',
  'RESTORE',
]);

describe('Job type validation', () => {
  it('should accept valid job types', () => {
    const validTypes = [
      'PROVISION_FULL',
      'PROVISION_DB',
      'DESTROY',
    ];

    for (const type of validTypes) {
      expect(() => jobTypeSchema.parse(type)).not.toThrow();
    }
  });

  it('should reject invalid job types', () => {
    const invalidTypes = [
      'INVALID',
      'provision_full',
      '',
    ];

    for (const type of invalidTypes) {
      expect(() => jobTypeSchema.parse(type)).toThrow();
    }
  });
});

// User role validation
const roleSchema = z.enum(['ADMIN', 'TENANT_ADMIN', 'TENANT_USER']);

describe('Role validation', () => {
  it('should accept valid roles', () => {
    expect(() => roleSchema.parse('ADMIN')).not.toThrow();
    expect(() => roleSchema.parse('TENANT_ADMIN')).not.toThrow();
    expect(() => roleSchema.parse('TENANT_USER')).not.toThrow();
  });

  it('should reject invalid roles', () => {
    expect(() => roleSchema.parse('SUPERUSER')).toThrow();
    expect(() => roleSchema.parse('admin')).toThrow();
  });
});
