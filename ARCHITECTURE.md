# Apex Provisioner Platform - Architecture

## Vision

Self-service SaaS platform for Oracle APEX hosting (and future services).
Users register, pick services, configure, pay, deploy — like MaxAPEX meets Hetzner/DigitalOcean.

## Two Deployment Modes

### Shared (multi-tenant)
- One Oracle DB, multiple workspaces
- Quick provisioning (minutes): CREATE USER + APEX workspace + ORDS mapping
- Cheap, shared resources
- Good for: free tier, small projects, dev/test

### Dedicated
- Full VM stack per tenant (DB + ORDS + proxy)
- Complete isolation
- Terraform/OpenTofu driven
- Good for: production, compliance, high-performance

## Project Consolidation

Current state: 5 separate repos → Target: 1 monorepo

```
homelab-core          ─┐
oracle-apex-prod       ├─► apex-provisioner-platform
oracle-apex-dev        │
homelab-orchestrator  ─┘
```

## Repository Structure

```
apex-provisioner-platform/
├── apps/
│   ├── api/                    # Backend API (Express + TypeScript)
│   └── web/                    # Admin UI (React + Vite)
├── infrastructure/
│   ├── bootstrap/              # One-time init (SOPS/age)
│   │   ├── init.sh             # Interactive setup wizard
│   │   └── bootstrap.enc.yaml  # Encrypted bootstrap secrets
│   ├── core/                   # OpenBao + Proxy + Provisioner VM
│   │   └── terraform/
│   └── services/               # Service templates (Terraform + scripts)
│       ├── oracle-apex/        # ← oracle-apex-prod moves here
│       │   ├── shared/         # Workspace-level provisioning
│       │   │   └── scripts/    # SQL migrations, PL/SQL packages
│       │   └── dedicated/      # Full VM stack
│       │       └── terraform/
│       ├── postgresql/         # Future service
│       └── wordpress/          # Future service
├── packages/
│   ├── providers/              # Infrastructure provider abstraction
│   │   ├── proxmox.ts          # Current
│   │   ├── hetzner.ts          # Future
│   │   └── digitalocean.ts     # Future
│   └── secrets/                # OpenBao client (replaces BWS)
│       └── openbao.ts
└── docker-compose.yml          # Local development
```

## Core Abstractions

### Infrastructure Provider (where things run)

```typescript
interface InfraProvider {
  name: string                                    // "proxmox", "hetzner", "digitalocean"
  createVM(spec: VMSpec): Promise<VMInstance>
  deleteVM(id: string): Promise<void>
  listVMs(): Promise<VMInstance[]>
  getStatus(id: string): Promise<VMStatus>
  // Future: snapshots, resize, networking
}
```

Implementations: ProxmoxProvider (now), HetznerProvider, DOProvider (later)

### Service Template (what gets deployed)

```typescript
interface ServiceTemplate {
  name: string                                    // "oracle-apex"
  plans: Plan[]                                   // shared-free, shared-pro, dedicated
  provision(tenant: Tenant, plan: Plan): Promise<Deployment>
  deprovision(deployment: Deployment): Promise<void>
  getStatus(deployment: Deployment): Promise<ServiceStatus>
  configure(deployment: Deployment, config: ServiceConfig): Promise<void>
}
```

Oracle APEX template has two provision strategies:
- **shared**: SQL scripts on existing DB (workspace creation)
- **dedicated**: Terraform apply for new VMs (full stack)

### Management Plane (who requests what)

```
User → register → pick service → configure → pay → deploy
Admin → see all tenants → resource management → monitoring
```

## Architecture Diagram

```
┌─────────────────────────────────────┐
│  Provisioner Platform (Web UI/API)  │
│  - Tenant management                │
│  - Service catalog                  │
│  - Billing/quotas                   │
│  - Monitoring                       │
└──────────┬──────────────────────────┘
           │
     ┌─────┴─────┐
     │           │
  Shared      Dedicated
     │           │
     ▼           ▼
  Existing    Terraform
  Oracle DB   → New VMs
  + workspace + Full stack
     │           │
     └─────┬─────┘
           │
     ┌─────▼─────┐
     │  OpenBao   │  ← single secret provider
     │  (per-     │
     │  tenant    │
     │  paths)    │
     └───────────┘
```

## Secret Management

### Single provider: OpenBao

No more BWS dependency. Bootstrap uses SOPS/age (local encrypted file),
everything else goes through OpenBao.

```
OpenBao paths:
  secret/platform/          # Platform-level secrets (JWT, DB creds)
  secret/providers/proxmox/ # Infra provider credentials
  secret/tenants/{id}/      # Per-tenant secrets (DB passwords, API keys)
  secret/services/{id}/     # Per-service instance secrets
```

## Bootstrap Flow (from zero)

```
You (your machine)
  │
  ▼
./init.sh                          # Interactive, one-time
  ├─ "Proxmox IP?" → 192.168.1.156
  ├─ "API token?" → terraform@pve!...
  ├─ "Cloudflare token?" → ...
  ├─ "Domain?" → armands.dev
  ├─ SSH key generation
  ├─ Password generation (OpenBao, DB, admin)
  └─ → bootstrap.enc.yaml (SOPS/age encrypted)
  │
  ▼
./deploy.sh bootstrap              # Automatic
  ├─ 1. OpenBao VM (192.168.100.20)
  ├─ 2. Proxy VM (192.168.100.10) — Traefik + cloudflared
  ├─ 3. Provisioner VM (192.168.100.30) — the app itself
  │      ├─ PostgreSQL + Redis
  │      ├─ API + Web UI
  │      └─ OpenBao AppRole auth
  ├─ 4. Bootstrap secrets → OpenBao
  └─ 5. DNS: provisioner.armands.dev → Cloudflare tunnel
  │
  ▼
https://provisioner.armands.dev    # Ready
  ├─ First login: admin registration
  ├─ Add infra provider (Proxmox — already known from bootstrap)
  └─ Activate first service: "Oracle APEX" template
```

## Deployment Modes: Private vs Public

### Private mode (development + testing)

The provisioner runs on the internal network, accessible only to the admin.
The proxy VM is still deployed — it handles public-facing services (portfolio,
Minecraft server, etc.) via Cloudflare tunnel — but the provisioner is NOT
exposed through it. This is the default for Phase 1-2.

```
Internet → Cloudflare tunnel → Traefik (.100.10)
                                   │
                          ┌────────┴────────┐
                          ▼                  ▼
                     portfolio.         minecraft.
                     armands.dev        armands.dev
                     (static/app)       (TCP proxy)

Your machine ──SSH tunnel──► Proxmox (192.168.1.156)
                                │
                   ┌────────────┼────────────┐────────────┐
                   ▼            ▼            ▼            ▼
               Proxy VM     OpenBao     Provisioner   Oracle DB
               .100.10      .100.20      .100.30      .100.40
               (Traefik +                (internal
               cloudflared)               only)

                   Provisioner access via:
                   - SSH tunnel: ssh -L 3000:192.168.100.30:3000 root@192.168.1.156
                   - Or Tailscale/Headscale VPN
                   - Or direct if on same LAN
```

Advantages:
- Provisioner has zero attack surface from internet
- Public services (portfolio, Minecraft) work via Cloudflare tunnel
- Full provisioning works (shared + dedicated)
- Cloudflare DDoS protection covers public services

### Public mode (production SaaS)

When ready for real users, the provisioner also gets exposed through the proxy:

```
Internet → Cloudflare CDN → cloudflared tunnel → Traefik (.100.10)
               │                                      │
          DDoS protection                    ┌────────┼────────┐
          WAF rules                          ▼        ▼        ▼
          Bot protection              provisioner  portfolio  minecraft
          Real IP hidden              .armands.dev .armands.. .armands..
```

The transition from private → public is just:
1. Add Traefik route for provisioner.armands.dev → .100.30
2. Add Cloudflare tunnel route for provisioner.armands.dev
3. Enable WAF rules for provisioner endpoints
4. Enable public registration

## Security & Abuse Protection

### Network layer (Proxmox host firewall)

```bash
# Only allow local network + established connections
iptables -A INPUT -s 192.168.1.0/24 -j ACCEPT    # LAN
iptables -A INPUT -s 192.168.100.0/24 -j ACCEPT   # VM network
iptables -A INPUT -i lo -j ACCEPT                  # Loopback
iptables -A INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A INPUT -j DROP                           # Block everything else
```

Proxmox management (8006) is never exposed to the internet.

### Application layer (provisioner API)

Already implemented:
- Rate limiting on all API endpoints
- Stricter rate limiting on auth endpoints
- JWT authentication required for all protected routes
- WebSocket authentication via token
- CORS restricted to known origins
- Registration closed after first admin user

Needed for public mode:
- Email verification before workspace provisioning
- CAPTCHA on registration
- Per-tenant resource quotas (max workspaces, max storage)
- Payment required before provisioning (Stripe)
- Provisioning queue with concurrency limits (BullMQ)
- Admin approval for dedicated servers

### Cloudflare layer (when public)

Free tier provides:
- L3/L4 DDoS mitigation (automatic, unlimited)
- Under Attack Mode (5-second challenge page)
- Bot Fight Mode
- Basic WAF rules (5 custom rules on free)
- Rate limiting rules

Recommended WAF rules:
- Block non-EU traffic (if EU-only service)
- Challenge requests without valid User-Agent
- Rate limit: /api/auth/* → 10 req/min per IP
- Rate limit: /api/tenants/*/provision → 3 req/hour per user

### Resource abuse prevention

The real risk is not DDoS but resource abuse:
- Someone orders 100 workspaces → DB runs out of memory
- Someone runs heavy queries → affects other tenants

Mitigations:
- Oracle Resource Manager profiles per workspace (CPU/session limits)
- Tablespace quotas per tenant (storage limits)
- Connection pool limits per workspace via ORDS
- Provisioning requires payment above free tier
- Admin alerts on unusual resource consumption
- Kill switch: admin can disable any tenant instantly

## Implementation Phases

### Phase 1: Foundation
- [ ] Commit security fixes to all affected repos
- [ ] Restructure provisioner platform monorepo
- [ ] Implement bootstrap (init.sh + SOPS, remove BWS)
- [ ] OpenBao integration (replace BWS provider)

### Phase 2: Shared APEX Hosting (quickest business value)
- [ ] Shared provisioning: workspace creation on existing DB
- [ ] User self-service registration + workspace ordering
- [ ] Basic admin dashboard
- [ ] DNS/subdomain management per tenant

### Phase 3: Dedicated APEX
- [ ] Dedicated provisioning: full VM stack via Terraform
- [ ] Resource management (CPU, RAM, storage limits)
- [ ] VM lifecycle (start, stop, snapshot, resize)

### Phase 4: Multi-cloud + Billing
- [ ] Hetzner Cloud provider
- [ ] DigitalOcean provider
- [ ] Stripe/payment integration
- [ ] Usage metering + invoicing

### Phase 5: Service Catalog Expansion
- [ ] PostgreSQL hosting
- [ ] WordPress hosting
- [ ] Custom service template SDK

## Current Infrastructure

- Proxmox: 192.168.1.156:8006 (node: tir)
- Domain: armands.dev (Cloudflare)
- Provisioner: runs on Proxmox VM (for now)
- Target: self-managing (provisioner manages its own infra)
