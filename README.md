# APEX Provisioner Platform

> **Status: archived, superseded by [homelab-orchestrator](https://github.com/bozsikarmand/homelab-orchestrator).**
> This was an earlier, standalone attempt at self-service Oracle APEX provisioning on Proxmox VE.
> Its ideas (tenant/job model, BullMQ worker, pluggable secret providers) were carried over into
> homelab-orchestrator, which is the maintained version.
>
> **What runs without infrastructure:** the web UI and the API with PostgreSQL and Redis
> (`pnpm install && docker compose up -d && pnpm db:generate && pnpm db:push && pnpm dev`)
> and the API unit tests (`pnpm --filter api exec vitest run`). Actual provisioning needs a Proxmox VE cluster
> and Terraform modules that were kept in a separate private repository, so it cannot be reproduced from here.

Self-service platform for provisioning Oracle APEX environments on Proxmox VE.

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     APEX Provisioner Platform                    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─────────────┐     ┌─────────────┐     ┌─────────────┐       │
│  │   React     │────▶│   Express   │────▶│  BullMQ     │       │
│  │   Frontend  │     │   API       │     │  Worker     │       │
│  └─────────────┘     └─────────────┘     └─────────────┘       │
│                             │                   │               │
│                             ▼                   ▼               │
│                      ┌─────────────┐     ┌─────────────┐       │
│                      │ PostgreSQL  │     │   Redis     │       │
│                      │  (Tenants,  │     │   (Queue)   │       │
│                      │   Jobs)     │     │             │       │
│                      └─────────────┘     └─────────────┘       │
│                                                 │               │
│                                                 ▼               │
│                      ┌──────────────────────────────────┐      │
│                      │      Terraform/OpenTofu          │      │
│                      │    (oracle-apex-prod repo)       │      │
│                      └──────────────────────────────────┘      │
│                                     │                          │
└─────────────────────────────────────┼──────────────────────────┘
                                      ▼
                      ┌──────────────────────────────────┐
                      │         Proxmox VE               │
                      │  ┌────────┐ ┌────────┐ ┌────────┐│
                      │  │ Proxy  │ │  Web   │ │   DB   ││
                      │  │  VM    │ │  VM    │ │   VM   ││
                      │  └────────┘ └────────┘ └────────┘│
                      └──────────────────────────────────┘
```

## Prerequisites

- Node.js 20+
- pnpm 9+
- Docker & Docker Compose
- Access to oracle-apex-prod repository

## Quick Start

```bash
# Install dependencies
pnpm install

# Start PostgreSQL and Redis
docker compose up -d

# Generate Prisma client
pnpm db:generate

# Push database schema
pnpm db:push

# Start development servers
pnpm dev
```

## Project Structure

```
apex-provisioner-platform/
├── apps/
│   ├── api/                 # Express backend
│   │   ├── prisma/          # Database schema
│   │   └── src/
│   │       ├── routes/      # API endpoints
│   │       └── queue/       # BullMQ workers
│   └── web/                 # React frontend
│       └── src/
│           └── pages/       # UI pages
├── packages/
│   └── shared/              # Shared types and validation
├── docker-compose.yml       # PostgreSQL + Redis
└── turbo.json               # Monorepo configuration
```

## Configuration

Copy `.env.example` to `.env` and configure:

```bash
cp .env.example .env
```

Key variables:
- `DATABASE_URL` - PostgreSQL connection string
- `REDIS_URL` - Redis connection string
- `TERRAFORM_REPO_PATH` - Path to oracle-apex-prod repository
- `SECRET_PROVIDER` - Default secret provider (bitwarden, vault, etc.)

## Development

```bash
# Run all apps
pnpm dev

# Run specific app
pnpm --filter @apex-provisioner/api dev
pnpm --filter @apex-provisioner/web dev

# Database commands
pnpm db:studio    # Open Prisma Studio
pnpm db:migrate   # Create migration
pnpm db:push      # Push schema changes
```

## API Endpoints

### Tenants
- `GET /api/tenants` - List all tenants
- `GET /api/tenants/:id` - Get tenant details
- `POST /api/tenants` - Create tenant
- `PATCH /api/tenants/:id` - Update tenant
- `DELETE /api/tenants/:id` - Delete tenant

### Jobs
- `GET /api/jobs` - List jobs
- `GET /api/jobs/:id` - Get job with logs
- `POST /api/jobs` - Create and queue job
- `POST /api/jobs/:id/cancel` - Cancel pending job

### Health
- `GET /api/health` - Health check

## Job Types

| Type | Description |
|------|-------------|
| `PROVISION_FULL` | Deploy full 3-VM stack (proxy + web + db) |
| `PROVISION_DB` | Deploy database VM only |
| `PROVISION_WEB` | Deploy web VM only |
| `PROVISION_PROXY` | Deploy proxy VM only |
| `DESTROY` | Destroy tenant infrastructure |
| `UPDATE_SECRETS` | Update secrets in provider |
| `BACKUP` | Create infrastructure backup |
| `RESTORE` | Restore from backup |

## Supported Secret Providers

- Bitwarden Secrets Manager
- HashiCorp Vault
- AWS Secrets Manager
- Azure Key Vault
- GCP Secret Manager
- 1Password
- Doppler
