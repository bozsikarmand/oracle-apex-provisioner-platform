# Phase 1: Foundation — Changelog

## Step 1: Infrastructure restructure

### Copied from homelab-core
- Terraform modules (proxmox-vm, cloud-init-openbao, provisioner-openbao, cloud-init-proxy, provisioner-proxy) → `infrastructure/core/terraform/modules/`
- Production environment (main.tf, variables.tf, terraform.tfvars.example, deploy.sh) → `infrastructure/core/terraform/environments/prod/`

### Copied from oracle-apex-prod
- Terraform modules (cloud-init-db, provisioner-db with 36 SQL migrations + 19 PL/SQL packages + 4 Java files, cloud-init-web, provisioner-web) → `infrastructure/services/oracle-apex/dedicated/terraform/modules/`
- Production environment → `infrastructure/services/oracle-apex/dedicated/terraform/environments/prod/`
- CI/CD scripts → `infrastructure/services/oracle-apex/scripts/cicd/`

### Copied from homelab-orchestrator
- Ansible playbook (harden-proxmox.yaml) + templates → `infrastructure/ansible/`

### Module path updates
- `infrastructure/services/oracle-apex/dedicated/terraform/environments/prod/main.tf`: Changed git references (`git::git@github.com:.../homelab-core.git//...`) to local paths (`../../../../../../core/terraform/modules/proxmox-vm`)
- Removed `github_username` and `homelab_core_version` variables from oracle-apex variables.tf
- `infrastructure/terraform/environments/prod/main.tf` and `quickstart/main.tf`: Updated proxmox-vm source to `../../../core/terraform/modules/proxmox-vm`
- Deleted duplicate `infrastructure/terraform/modules/proxmox-vm/` (replaced by more mature homelab-core version)

## Step 2: Bootstrap system (SOPS/age replaces BWS)

### New files
- `infrastructure/bootstrap/init.sh` — Interactive one-time setup wizard:
  - Checks prerequisites (sops, age, tofu/terraform, jq, ssh-keygen)
  - Prompts for Proxmox, Cloudflare, domain, OpenBao config
  - Generates age keypair, SSH deploy keypair, random passwords
  - Encrypts everything into `bootstrap.enc.yaml` with SOPS/age
  - Supports `--rekey` for re-encryption with new age key

- `infrastructure/bootstrap/deploy.sh` — Central deployment script:
  - Decrypts bootstrap.enc.yaml, loads secrets into TF_VAR env vars
  - Commands: `bootstrap`, `plan`, `apply`, `destroy`, `apex plan/apply/destroy`
  - Bootstrap flow: deploy OpenBao → SSH read AppRole creds → store back in bootstrap.enc.yaml → SSH tunnel → re-apply with real creds
  - Manages SSH tunnel lifecycle automatically

### Updated deploy scripts (BWS → SOPS)
- `infrastructure/core/terraform/environments/prod/deploy.sh` — Now uses `sops --decrypt` + `yq` instead of `bws secret list`
- `infrastructure/services/oracle-apex/dedicated/terraform/environments/prod/deploy.sh` — Same SOPS migration

## Step 3: OpenBao SecretProvider

### New file
- `apps/api/src/services/secrets/openbao.ts` — Implements `SecretProvider` interface:
  - Uses existing `OpenBaoService` (KV v2) under the hood
  - Path structure: `tenants/{tenantId}/` for per-tenant secrets
  - Single KV v2 write for `initializeTenantSecrets` (all secrets in one API call)
  - Read-modify-write for individual `setSecret`/`deleteSecret` operations

### Modified files
- `apps/api/src/services/secrets/index.ts`:
  - Added `openbao` case to `getSecretProvider()` factory
  - Added `openbao` to `isProviderAvailable()` (always true, config validated in OpenBaoService)
  - OpenBao listed first in `getAvailableProviders()`
  - Added provider info entry for OpenBao

- `apps/web/src/pages/setup/SecretsProviderStep.tsx`:
  - OpenBao is now the first option with "(Recommended)" label
  - Updated description to emphasize self-hosted, no external dependencies

## Step 4: Fixes and verification

### TypeScript fixes
- `apps/web/src/pages/setup/SecretsProviderStep.tsx`: Fixed colorClasses type narrowing (pre-existing TS18048 error)
- `apps/web/src/pages/setup/AuthProviderStep.tsx`: Same fix for colorClasses

### .gitignore
- Added `infrastructure/bootstrap/.keys/` (SSH deploy keys)
- Added `infrastructure/bootstrap/bootstrap.yaml` (unencrypted secrets — only encrypted version committed)

### Build verification
- Web build: passes
- API build: no errors in any Phase 1 files (pre-existing errors in auth.ts, oidc.ts, config.ts unrelated to Phase 1)

## Resulting structure

```
infrastructure/
├── bootstrap/                          # NEW — SOPS/age bootstrap
│   ├── init.sh                         # Interactive setup wizard
│   ├── deploy.sh                       # Central deployment script
│   └── .keys/                          # SSH keys (gitignored)
├── core/                               # FROM homelab-core
│   └── terraform/
│       ├── environments/prod/
│       │   ├── main.tf
│       │   ├── variables.tf
│       │   ├── terraform.tfvars.example
│       │   └── deploy.sh              # Updated: SOPS instead of BWS
│       └── modules/
│           ├── proxmox-vm/            # Shared base module
│           ├── cloud-init-openbao/
│           ├── provisioner-openbao/
│           ├── cloud-init-proxy/
│           └── provisioner-proxy/
├── services/
│   └── oracle-apex/
│       ├── dedicated/                  # FROM oracle-apex-prod
│       │   └── terraform/
│       │       ├── environments/prod/
│       │       │   ├── main.tf        # Updated: local module paths
│       │       │   ├── variables.tf   # Removed git ref variables
│       │       │   └── deploy.sh      # Updated: SOPS instead of BWS
│       │       └── modules/
│       │           ├── cloud-init-db/
│       │           ├── provisioner-db/
│       │           │   └── scripts/sql/ (36 migrations + 19 packages)
│       │           ├── cloud-init-web/
│       │           └── provisioner-web/
│       └── scripts/cicd/
├── ansible/                            # FROM homelab-orchestrator
│   ├── playbooks/harden-proxmox.yaml
│   ├── templates/
│   └── inventory.ini.example
└── terraform/                          # EXISTING (provisioner app)
    ├── environments/
    │   ├── prod/main.tf               # Updated: core proxmox-vm path
    │   └── quickstart/main.tf         # Updated: core proxmox-vm path
    └── modules/
        ├── provisioner/
        ├── proxmox-ct/
        └── cloud-init/
```
