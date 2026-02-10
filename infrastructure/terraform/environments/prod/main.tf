# APEX Provisioner Platform - Production Environment
#
# This creates a VM on Proxmox with Oracle Linux 9:
# - PostgreSQL 16
# - Redis 7
# - Node.js 20 + PM2
# - Nginx reverse proxy
#
# Secrets Provider: Auto-discovery between OpenBao and Infisical
# - If openbao_address is set -> uses OpenBao
# - If infisical_client_id is set -> uses Infisical
# - secrets_provider variable can override auto-detection (auto/openbao/infisical)

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    proxmox = {
      source  = "bpg/proxmox"
      version = ">= 0.70.0"
    }
    null = {
      source  = "hashicorp/null"
      version = ">= 3.0"
    }
    infisical = {
      source  = "Infisical/infisical"
      version = ">= 0.12.0"
    }
    vault = {
      source  = "hashicorp/vault"
      version = ">= 4.0.0"
    }
  }
}

# =============================================================================
# Secrets Provider Selection
# =============================================================================

variable "secrets_provider" {
  description = "Secrets provider to use: auto, openbao, or infisical"
  type        = string
  default     = "auto"

  validation {
    condition     = contains(["auto", "openbao", "infisical"], var.secrets_provider)
    error_message = "secrets_provider must be one of: auto, openbao, infisical"
  }
}

# =============================================================================
# OpenBao Configuration (optional)
# =============================================================================

variable "openbao_address" {
  description = "OpenBao server address (e.g., https://192.168.100.20:8200)"
  type        = string
  default     = ""
}

variable "openbao_role_id" {
  description = "OpenBao AppRole Role ID"
  type        = string
  default     = ""
  sensitive   = true
}

variable "openbao_secret_id" {
  description = "OpenBao AppRole Secret ID"
  type        = string
  default     = ""
  sensitive   = true
}

variable "openbao_secret_path" {
  description = "Path to secrets in OpenBao KV v2 (without 'secret/' prefix)"
  type        = string
  default     = "apex-provisioner"
}

variable "openbao_skip_tls_verify" {
  description = "Skip TLS verification for OpenBao"
  type        = bool
  default     = true
}

# =============================================================================
# Infisical Configuration (optional)
# =============================================================================

variable "infisical_client_id" {
  description = "Infisical Machine Identity Client ID"
  type        = string
  default     = ""
  sensitive   = true
}

variable "infisical_client_secret" {
  description = "Infisical Machine Identity Client Secret"
  type        = string
  default     = ""
  sensitive   = true
}

variable "infisical_project_id" {
  description = "Infisical Project ID"
  type        = string
  default     = ""
}

variable "infisical_host" {
  description = "Infisical host URL"
  type        = string
  default     = "http://localhost:8080"
}

# =============================================================================
# Secrets Provider Auto-Discovery
# =============================================================================

locals {
  # Auto-discovery logic
  use_openbao = (
    var.secrets_provider == "openbao" ||
    (var.secrets_provider == "auto" && var.openbao_address != "")
  )

  use_infisical = (
    var.secrets_provider == "infisical" ||
    (var.secrets_provider == "auto" && !local.use_openbao && var.infisical_client_id != "")
  )

  # Unified secrets interface
  secrets = local.use_openbao ? {
    db_password        = data.vault_kv_secret_v2.apex[0].data["db-password"]
    redis_password     = data.vault_kv_secret_v2.apex[0].data["redis-password"]
    git_deploy_key_b64 = try(data.vault_kv_secret_v2.apex[0].data["git-deploy-key-b64"], "")
  } : local.use_infisical ? {
    db_password        = data.infisical_secrets.apex[0].secrets["db-password"].value
    redis_password     = data.infisical_secrets.apex[0].secrets["redis-password"].value
    git_deploy_key_b64 = try(data.infisical_secrets.apex[0].secrets["git-deploy-key-b64"].value, "")
  } : {
    db_password        = ""
    redis_password     = ""
    git_deploy_key_b64 = ""
  }

  ssh_public_keys    = [file(var.ssh_public_key_path)]
  git_deploy_key     = local.secrets.git_deploy_key_b64 != "" ? base64decode(local.secrets.git_deploy_key_b64) : ""
}

# =============================================================================
# OpenBao Provider (Vault-compatible)
# =============================================================================

provider "vault" {
  alias                = "openbao"
  address              = var.openbao_address != "" ? var.openbao_address : "http://localhost:8200"
  skip_child_token     = true
  skip_tls_verify      = var.openbao_skip_tls_verify
  skip_get_vault_version = true

  auth_login {
    path = "auth/approle/login"
    parameters = {
      role_id   = var.openbao_role_id
      secret_id = var.openbao_secret_id
    }
  }
}

data "vault_kv_secret_v2" "apex" {
  count    = local.use_openbao ? 1 : 0
  provider = vault.openbao
  mount    = "secret"
  name     = var.openbao_secret_path
}

# =============================================================================
# Infisical Provider
# =============================================================================

provider "infisical" {
  host          = var.infisical_host
  client_id     = var.infisical_client_id != "" ? var.infisical_client_id : "unused"
  client_secret = var.infisical_client_secret != "" ? var.infisical_client_secret : "unused"
}

data "infisical_secrets" "apex" {
  count        = local.use_infisical ? 1 : 0
  env_slug     = "prod"
  workspace_id = var.infisical_project_id
  folder_path  = "/"
}

# Proxmox provider configuration
provider "proxmox" {
  endpoint  = var.proxmox_endpoint
  api_token = var.proxmox_api_token
  insecure  = var.proxmox_insecure

  ssh {
    agent    = true
    username = var.proxmox_ssh_user
  }
}

# Cloud-init configuration
module "cloud_init" {
  source = "../../modules/cloud-init"

  hostname            = var.hostname
  username            = var.deploy_user
  ssh_authorized_keys = local.ssh_public_keys
  os_type             = var.os_type
}

# VM
module "platform_vm" {
  source = "../../../core/terraform/modules/proxmox-vm"

  vm_name     = var.hostname
  vm_id       = var.vm_id
  target_node = var.proxmox_node
  description = "APEX Provisioner Platform - Self-service Oracle APEX deployment"
  tags        = ["homelab", "apex", "provisioner"]

  # Hardware
  cpu_cores = var.cpu_cores
  memory_mb = var.memory_mb
  disk_size = var.disk_size
  hugepages = ""

  # Network
  network_bridge = var.network_bridge
  ip_address     = var.ip_address
  gateway        = var.gateway
  dns_servers    = var.dns_servers

  # OS
  os_type    = var.os_type
  os_version = var.os_version

  # Cloud-init
  cloud_init_user       = var.deploy_user
  cloud_init_ssh_keys   = local.ssh_public_keys
  cloud_init_user_data  = module.cloud_init.user_data
  cloud_init_datastore  = var.cloud_init_datastore
  cloud_image_datastore = var.cloud_image_datastore

  # Storage
  storage_pool = var.storage_pool

  # SSH
  ssh_jump_host        = var.ssh_jump_host
  ssh_private_key_path = var.ssh_private_key_path
  ssh_bastion_user     = var.proxmox_ssh_user

  # Startup
  startup_order = 3
  startup_delay = 20
}

# Provision the VM with required services
module "provisioner" {
  source     = "../../modules/provisioner"
  depends_on = [module.platform_vm]

  vm_id                = module.platform_vm.vm_id
  ssh_host             = module.platform_vm.ip_address
  ssh_user             = var.deploy_user
  ssh_private_key_path = var.ssh_private_key_path

  # Bastion
  bastion_host             = var.ssh_jump_host
  bastion_user             = var.proxmox_ssh_user
  bastion_private_key_path = var.ssh_bastion_key_path

  # PostgreSQL (secrets from auto-discovered provider)
  db_password = local.secrets.db_password
  db_name     = var.db_name
  db_user     = var.db_user

  # Redis (secrets from auto-discovered provider)
  redis_password = local.secrets.redis_password

  # Application
  node_version        = "20"
  app_dir             = "/opt/apex-provisioner"
  api_port            = 3001
  domain              = var.domain
  terraform_repo_path = var.terraform_repo_path
  app_git_repo        = var.app_git_repo
  git_deploy_key      = local.git_deploy_key
}

# =============================================================================
# Outputs
# =============================================================================

output "vm_ip" {
  description = "APEX Provisioner Platform VM IP"
  value       = module.platform_vm.ip_address
}

output "secrets_provider_used" {
  description = "Which secrets provider was used"
  value       = local.use_openbao ? "openbao" : (local.use_infisical ? "infisical" : "none")
}

output "summary" {
  description = "APEX Provisioner Platform deployment summary"
  value       = <<-EOT
    ============================================================
    APEX PROVISIONER PLATFORM
    ============================================================

    VM IP:           ${module.platform_vm.ip_address}
    Secrets Provider: ${local.use_openbao ? "OpenBao (${var.openbao_address})" : (local.use_infisical ? "Infisical" : "NONE - secrets not configured!")}
    SSH:             ssh -J root@${var.ssh_jump_host} ${var.deploy_user}@${module.platform_vm.ip_address}
    Web UI:          http://${module.platform_vm.ip_address}
    API Health:      http://${module.platform_vm.ip_address}/api/health

    ============================================================
  EOT
}
