import * as jose from 'jose';
import { UserRole } from '@prisma/client';
import { getConfigService } from './config.js';

/**
 * OIDC Configuration interface
 */
export interface OidcConfig {
  issuerUrl: string;
  clientId: string;
  clientSecret?: string;
  enabled: boolean;
}

/**
 * OIDC Token Claims from Keycloak
 */
export interface OidcClaims {
  sub: string;
  email?: string;
  preferred_username?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  roles?: string[];
  realm_access?: {
    roles: string[];
  };
  resource_access?: {
    [clientId: string]: {
      roles: string[];
    };
  };
}

/**
 * Normalized user info from OIDC token
 */
export interface OidcUserInfo {
  sub: string;
  email: string;
  name: string;
  roles: string[];
  rawClaims: OidcClaims;
}

// Cache for JWKS
let jwksCache: jose.JWTVerifyGetKey | null = null;
let jwksCacheIssuer: string | null = null;

/**
 * OIDC Service for Keycloak integration
 */
export class OidcService {
  private config: OidcConfig | null = null;
  private configLoaded = false;

  /**
   * Load OIDC configuration from database
   */
  async loadConfig(): Promise<OidcConfig | null> {
    if (this.configLoaded) {
      return this.config;
    }

    const configService = getConfigService();

    const enabled = await configService.getConfig<boolean>('oidc.enabled');
    if (!enabled) {
      this.configLoaded = true;
      this.config = null;
      return null;
    }

    const issuerUrl = await configService.getConfig<string>('oidc.issuerUrl');
    const clientId = await configService.getConfig<string>('oidc.clientId');
    const clientSecret = await configService.getConfig<string>('oidc.clientSecret');

    if (!issuerUrl || !clientId) {
      this.configLoaded = true;
      this.config = null;
      return null;
    }

    this.config = {
      issuerUrl,
      clientId,
      clientSecret: clientSecret || undefined,
      enabled: true,
    };
    this.configLoaded = true;

    return this.config;
  }

  /**
   * Check if OIDC is enabled
   */
  async isEnabled(): Promise<boolean> {
    const config = await this.loadConfig();
    return config?.enabled ?? false;
  }

  /**
   * Get OIDC configuration (for frontend)
   */
  async getPublicConfig(): Promise<{ enabled: boolean; issuerUrl?: string; clientId?: string } | null> {
    const config = await this.loadConfig();
    if (!config) {
      return { enabled: false };
    }

    return {
      enabled: true,
      issuerUrl: config.issuerUrl,
      clientId: config.clientId,
    };
  }

  /**
   * Get JWKS key set for token verification
   */
  private async getJwks(issuerUrl: string): Promise<jose.JWTVerifyGetKey> {
    // Use cached JWKS if available and for same issuer
    if (jwksCache && jwksCacheIssuer === issuerUrl) {
      return jwksCache;
    }

    const jwksUrl = `${issuerUrl}/protocol/openid-connect/certs`;
    jwksCache = jose.createRemoteJWKSet(new URL(jwksUrl));
    jwksCacheIssuer = issuerUrl;

    return jwksCache;
  }

  /**
   * Verify and decode an OIDC access token
   */
  async verifyToken(token: string): Promise<OidcUserInfo | null> {
    const config = await this.loadConfig();
    if (!config) {
      return null;
    }

    try {
      const jwks = await this.getJwks(config.issuerUrl);

      const { payload } = await jose.jwtVerify(token, jwks, {
        issuer: config.issuerUrl,
        audience: config.clientId,
      });

      const claims = payload as unknown as OidcClaims;

      // Extract roles from Keycloak token structure
      const roles = this.extractRoles(claims, config.clientId);

      return {
        sub: claims.sub,
        email: claims.email || claims.preferred_username || claims.sub,
        name: claims.name || claims.preferred_username || 'Unknown',
        roles,
        rawClaims: claims,
      };
    } catch (error) {
      console.error('OIDC token verification failed:', error);
      return null;
    }
  }

  /**
   * Extract roles from Keycloak token
   */
  private extractRoles(claims: OidcClaims, clientId: string): string[] {
    const roles: string[] = [];

    // Direct roles claim (if configured in Keycloak mapper)
    if (claims.roles && Array.isArray(claims.roles)) {
      roles.push(...claims.roles);
    }

    // Realm roles
    if (claims.realm_access?.roles) {
      roles.push(...claims.realm_access.roles);
    }

    // Client-specific roles
    if (claims.resource_access?.[clientId]?.roles) {
      roles.push(...claims.resource_access[clientId].roles);
    }

    // Deduplicate
    return [...new Set(roles)];
  }

  /**
   * Map OIDC roles to application roles
   */
  mapToAppRole(oidcRoles: string[]): UserRole {
    // Map Keycloak roles to application roles
    // Priority: admin > operator/tenant_admin > viewer/tenant_user
    if (oidcRoles.includes('admin')) {
      return 'ADMIN';
    }
    if (oidcRoles.includes('operator') || oidcRoles.includes('tenant_admin')) {
      return 'TENANT_ADMIN';
    }
    // Default role for viewers and unknown roles
    return 'TENANT_USER';
  }

  /**
   * Save OIDC configuration
   */
  async saveConfig(config: Omit<OidcConfig, 'enabled'> & { enabled?: boolean }): Promise<void> {
    const configService = getConfigService();

    await configService.setConfig('oidc.enabled', config.enabled ?? true);
    await configService.setConfig('oidc.issuerUrl', config.issuerUrl);
    await configService.setConfig('oidc.clientId', config.clientId);

    if (config.clientSecret) {
      await configService.setConfig('oidc.clientSecret', config.clientSecret, true);
    }

    // Invalidate cache
    this.configLoaded = false;
    this.config = null;
    jwksCache = null;
    jwksCacheIssuer = null;
  }

  /**
   * Test OIDC connection by fetching well-known configuration
   */
  async testConnection(issuerUrl: string): Promise<{ success: boolean; error?: string }> {
    try {
      const wellKnownUrl = `${issuerUrl}/.well-known/openid-configuration`;
      const response = await fetch(wellKnownUrl);

      if (!response.ok) {
        return { success: false, error: `Failed to fetch OIDC configuration: ${response.status}` };
      }

      const config = await response.json();

      // Verify required endpoints exist
      if (!config.authorization_endpoint || !config.token_endpoint || !config.jwks_uri) {
        return { success: false, error: 'Invalid OIDC configuration: missing required endpoints' };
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
   * Clear configuration cache (for reloading after config changes)
   */
  clearCache(): void {
    this.configLoaded = false;
    this.config = null;
    jwksCache = null;
    jwksCacheIssuer = null;
  }
}

// Singleton instance
let oidcService: OidcService | null = null;

export function getOidcService(): OidcService {
  if (!oidcService) {
    oidcService = new OidcService();
  }
  return oidcService;
}
