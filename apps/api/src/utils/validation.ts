import { prisma } from '../index.js';

/**
 * Check if a network prefix is already used by another tenant
 */
export async function isNetworkPrefixAvailable(
  networkPrefix: string,
  excludeTenantId?: string
): Promise<{ available: boolean; conflictingTenant?: string }> {
  const existing = await prisma.tenant.findFirst({
    where: {
      networkPrefix,
      status: { not: 'DELETED' },
      ...(excludeTenantId && { id: { not: excludeTenantId } }),
    },
    select: { id: true, name: true },
  });

  if (existing) {
    return { available: false, conflictingTenant: existing.name };
  }

  return { available: true };
}

/**
 * Check if a VM ID offset would conflict with existing tenants
 * Each tenant uses IDs: offset+10 (proxy), offset+20 (web), offset+30 (db)
 */
export async function isVmIdOffsetAvailable(
  vmIdOffset: number,
  proxmoxNode: string,
  excludeTenantId?: string
): Promise<{ available: boolean; conflictingTenant?: string; conflictingIds?: number[] }> {
  // VM IDs this tenant would use
  const requestedIds = [vmIdOffset + 10, vmIdOffset + 20, vmIdOffset + 30];

  // Find all tenants on the same Proxmox node
  const tenants = await prisma.tenant.findMany({
    where: {
      proxmoxNode,
      status: { not: 'DELETED' },
      ...(excludeTenantId && { id: { not: excludeTenantId } }),
    },
    select: { id: true, name: true, vmIdOffset: true },
  });

  // Check for conflicts
  for (const tenant of tenants) {
    const existingIds = [
      tenant.vmIdOffset + 10,
      tenant.vmIdOffset + 20,
      tenant.vmIdOffset + 30,
    ];

    const conflicts = requestedIds.filter((id) => existingIds.includes(id));
    if (conflicts.length > 0) {
      return {
        available: false,
        conflictingTenant: tenant.name,
        conflictingIds: conflicts,
      };
    }
  }

  return { available: true };
}

/**
 * Suggest an available VM ID offset for a given Proxmox node
 */
export async function suggestVmIdOffset(proxmoxNode: string): Promise<number> {
  const tenants = await prisma.tenant.findMany({
    where: {
      proxmoxNode,
      status: { not: 'DELETED' },
    },
    select: { vmIdOffset: true },
    orderBy: { vmIdOffset: 'desc' },
  });

  if (tenants.length === 0) {
    return 100; // Start at 100 for the first tenant
  }

  // Find the highest offset and add 100
  const maxOffset = Math.max(...tenants.map((t) => t.vmIdOffset));
  return maxOffset + 100;
}

/**
 * Suggest an available network prefix
 */
export async function suggestNetworkPrefix(): Promise<string> {
  const tenants = await prisma.tenant.findMany({
    where: {
      status: { not: 'DELETED' },
    },
    select: { networkPrefix: true },
    orderBy: { networkPrefix: 'desc' },
  });

  if (tenants.length === 0) {
    return '192.168.100'; // Default starting prefix
  }

  // Parse existing prefixes and find the next available
  const usedThirdOctets = new Set(
    tenants
      .map((t) => {
        const parts = t.networkPrefix.split('.');
        return parts.length === 3 ? parseInt(parts[2], 10) : null;
      })
      .filter((n): n is number => n !== null)
  );

  // Find next available third octet (100-254)
  for (let i = 100; i <= 254; i++) {
    if (!usedThirdOctets.has(i)) {
      return `192.168.${i}`;
    }
  }

  // Fallback - try different second octet
  for (let j = 169; j <= 254; j++) {
    for (let i = 1; i <= 254; i++) {
      const prefix = `192.${j}.${i}`;
      if (!tenants.some((t) => t.networkPrefix === prefix)) {
        return prefix;
      }
    }
  }

  throw new Error('No available network prefixes');
}

/**
 * Validate tenant configuration before creation/update
 */
export async function validateTenantConfig(
  config: {
    networkPrefix: string;
    vmIdOffset: number;
    proxmoxNode: string;
  },
  excludeTenantId?: string
): Promise<{ valid: boolean; errors: string[] }> {
  const errors: string[] = [];

  // Check network prefix
  const networkCheck = await isNetworkPrefixAvailable(config.networkPrefix, excludeTenantId);
  if (!networkCheck.available) {
    errors.push(
      `Network prefix ${config.networkPrefix} is already used by tenant "${networkCheck.conflictingTenant}"`
    );
  }

  // Check VM ID offset
  const vmIdCheck = await isVmIdOffsetAvailable(
    config.vmIdOffset,
    config.proxmoxNode,
    excludeTenantId
  );
  if (!vmIdCheck.available) {
    errors.push(
      `VM ID offset ${config.vmIdOffset} conflicts with tenant "${vmIdCheck.conflictingTenant}" ` +
        `(IDs: ${vmIdCheck.conflictingIds?.join(', ')})`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
