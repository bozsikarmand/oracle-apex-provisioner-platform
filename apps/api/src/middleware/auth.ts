import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, JwtPayload } from '../utils/jwt.js';
import { getOidcService } from '../services/oidc.js';
import { prisma } from '../index.js';

// Extend Express Request type
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
      authMethod?: 'local' | 'oidc';
    }
  }
}

// Type for authenticated requests
export interface AuthenticatedRequest extends Request {
  user: JwtPayload;
  authMethod: 'local' | 'oidc';
}

// Helper function to check if user is admin
export function isAdmin(req: Request): boolean {
  return req.user?.role === 'ADMIN';
}

/**
 * Authenticate using either local JWT or OIDC token
 * Supports both authentication methods simultaneously
 */
export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization header' });
  }

  const token = authHeader.substring(7);

  // First, try local JWT authentication
  try {
    const payload = verifyAccessToken(token);
    req.user = payload;
    req.authMethod = 'local';
    return next();
  } catch {
    // Local JWT failed, try OIDC
  }

  // Try OIDC authentication
  try {
    const oidcService = getOidcService();
    const isOidcEnabled = await oidcService.isEnabled();

    if (!isOidcEnabled) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    const oidcUser = await oidcService.verifyToken(token);

    if (!oidcUser) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }

    // Map OIDC user to local user or create/update
    const appRole = oidcService.mapToAppRole(oidcUser.roles);

    // Find or create user based on OIDC subject
    let user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: oidcUser.email },
          { oidcSubject: oidcUser.sub },
        ],
      },
    });

    if (!user) {
      // Create new user from OIDC
      user = await prisma.user.create({
        data: {
          email: oidcUser.email,
          name: oidcUser.name,
          oidcSubject: oidcUser.sub,
          role: appRole,
          isActive: true,
          // No password for OIDC-only users
        },
      });
    } else if (!user.oidcSubject) {
      // Link existing user to OIDC
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          oidcSubject: oidcUser.sub,
          // Optionally update role from OIDC
          // role: appRole,
        },
      });
    }

    req.user = {
      userId: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId || undefined,
    };
    req.authMethod = 'oidc';

    return next();
  } catch (error) {
    console.error('OIDC authentication error:', error);
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// Require specific roles
export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    next();
  };
}

// Require admin role
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  return requireRole('ADMIN')(req, res, next);
}

// Require tenant access (user belongs to the tenant or is admin)
export function requireTenantAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  // Admins can access any tenant
  if (req.user.role === 'ADMIN') {
    return next();
  }

  // Tenant users can only access their own tenant
  const tenantId = req.params.tenantId || req.params.id;
  if (req.user.tenantId && req.user.tenantId === tenantId) {
    return next();
  }

  return res.status(403).json({ error: 'Access denied to this tenant' });
}

// Require workspace access (owner of the workspace or admin)
export async function requireWorkspaceAccess(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  // Admins can access any workspace
  if (req.user.role === 'ADMIN') {
    return next();
  }

  // Check if user owns the workspace
  const workspaceId = (req.params.workspaceId || req.params.id) as string | undefined;
  if (workspaceId) {
    const { prisma } = await import('../index.js');
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId as string },
      select: { ownerId: true },
    });

    if (workspace && workspace.ownerId === req.user.userId) {
      return next();
    }
  }

  return res.status(403).json({ error: 'Access denied to this workspace' });
}
