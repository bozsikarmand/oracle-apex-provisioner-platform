import { prisma } from '../index.js';

/**
 * SubdomainService generates Traefik dynamic routing configuration
 * for custom subdomain access to APEX workspaces.
 *
 * Architecture:
 * - Custom subdomains: {subdomain}.apex.armands.dev → ORDS backend
 * - Traefik uses HTTP provider to poll this service for routing config
 * - Requires wildcard DNS: *.apex.armands.dev → Cloudflare Tunnel → Traefik
 *
 * Traefik static config addition needed:
 *   providers:
 *     http:
 *       endpoint: "http://api:3000/api/traefik/config"
 *       pollInterval: "30s"
 */
export class SubdomainService {

  /**
   * Generate Traefik dynamic configuration for all active workspaces
   * with custom subdomains. Returns a Traefik-compatible JSON config.
   */
  async generateTraefikConfig(): Promise<TraefikConfig> {
    const workspaces = await prisma.workspace.findMany({
      where: {
        status: 'ACTIVE',
        customSubdomain: { not: null },
      },
      include: {
        sharedDatabase: true,
      },
    });

    const routers: Record<string, TraefikRouter> = {};
    const services: Record<string, TraefikService> = {};

    for (const ws of workspaces) {
      if (!ws.customSubdomain || !ws.sharedDatabase.ordsBaseUrl) continue;

      const routerName = `ws-${ws.customSubdomain}`;
      const serviceName = `ws-svc-${ws.customSubdomain}`;

      // Router: match on subdomain host
      routers[routerName] = {
        rule: `Host(\`${ws.customSubdomain}.apex.armands.dev\`)`,
        service: serviceName,
        entryPoints: ['websecure'],
        tls: {},
      };

      // Service: proxy to ORDS backend with workspace path
      const ordsUrl = `${ws.sharedDatabase.ordsBaseUrl}/${ws.name.toLowerCase()}`;
      services[serviceName] = {
        loadBalancer: {
          servers: [{ url: ordsUrl }],
          passHostHeader: false,
        },
      };
    }

    return {
      http: {
        routers,
        services,
      },
    };
  }

  /**
   * Check if a subdomain is available (not already taken)
   */
  async isSubdomainAvailable(subdomain: string): Promise<boolean> {
    const existing = await prisma.workspace.findUnique({
      where: { customSubdomain: subdomain },
    });
    return !existing;
  }

  /**
   * Validate subdomain format
   */
  validateSubdomain(subdomain: string): { valid: boolean; error?: string } {
    if (subdomain.length < 3) {
      return { valid: false, error: 'Subdomain must be at least 3 characters' };
    }
    if (subdomain.length > 30) {
      return { valid: false, error: 'Subdomain must be at most 30 characters' };
    }
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(subdomain)) {
      return { valid: false, error: 'Subdomain must contain only lowercase letters, numbers, and hyphens' };
    }
    // Reserved subdomains
    const reserved = ['www', 'api', 'admin', 'mail', 'ftp', 'ns1', 'ns2', 'apex', 'ords'];
    if (reserved.includes(subdomain)) {
      return { valid: false, error: 'This subdomain is reserved' };
    }
    return { valid: true };
  }
}

// ── Traefik config types ──

interface TraefikConfig {
  http: {
    routers: Record<string, TraefikRouter>;
    services: Record<string, TraefikService>;
  };
}

interface TraefikRouter {
  rule: string;
  service: string;
  entryPoints: string[];
  tls: Record<string, unknown>;
}

interface TraefikService {
  loadBalancer: {
    servers: { url: string }[];
    passHostHeader: boolean;
  };
}

// Singleton
let subdomainService: SubdomainService | null = null;

export function getSubdomainService(): SubdomainService {
  if (!subdomainService) {
    subdomainService = new SubdomainService();
  }
  return subdomainService;
}
