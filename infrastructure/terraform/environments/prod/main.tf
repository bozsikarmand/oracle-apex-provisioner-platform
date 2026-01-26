# APEX Provisioner Platform - Production Environment
#
# This creates a VM on Proxmox with Oracle Linux 9:
# - PostgreSQL 16
# - Redis 7
# - Node.js 20 + PM2
# - Nginx reverse proxy
#
# Secrets are read from self-hosted Infisical
# Requires: TF_VAR_proxmox_api_token, TF_VAR_infisical_client_id,
#           TF_VAR_infisical_client_secret, TF_VAR_infisical_project_id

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
  }
}

# =============================================================================
# Variables for secrets (from BWS via TF_VAR)
# =============================================================================

variable "infisical_client_id" {
  description = "Infisical Machine Identity Client ID"
  type        = string
  sensitive   = true
}

variable "infisical_client_secret" {
  description = "Infisical Machine Identity Client Secret"
  type        = string
  sensitive   = true
}

variable "infisical_project_id" {
  description = "Infisical Project ID"
  type        = string
}

# =============================================================================
# Infisical Provider - Secrets Management
# =============================================================================

provider "infisical" {
  # Use localhost when running via SSH tunnel: ssh -L 8080:192.168.100.12:8080 root@192.168.1.156 -N
  host          = "http://localhost:8080"
  client_id     = var.infisical_client_id
  client_secret = var.infisical_client_secret
}

data "infisical_secrets" "apex_provisioner" {
  env_slug     = "prod"
  workspace_id = var.infisical_project_id
  folder_path  = "/"
}

locals {
  ssh_public_keys = [file(var.ssh_public_key_path)]

  # Secrets from Infisical (apex-provisioner-platform project)
  db_password    = data.infisical_secrets.apex_provisioner.secrets["db-password"].value
  redis_password = data.infisical_secrets.apex_provisioner.secrets["redis-password"].value
  # Deploy key is stored base64 encoded in Infisical to preserve newlines
  git_deploy_key_b64 = try(data.infisical_secrets.apex_provisioner.secrets["git-deploy-key-b64"].value, "")
  git_deploy_key     = local.git_deploy_key_b64 != "" ? base64decode(local.git_deploy_key_b64) : ""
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
  source = "../../modules/proxmox-vm"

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

  # PostgreSQL (secrets from Infisical)
  db_password = local.db_password
  db_name     = var.db_name
  db_user     = var.db_user

  # Redis (secrets from Infisical)
  redis_password = local.redis_password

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

output "summary" {
  description = "APEX Provisioner Platform deployment summary"
  value       = <<-EOT
    ============================================================
    APEX PROVISIONER PLATFORM
    ============================================================

    VM IP:        ${module.platform_vm.ip_address}
    SSH:          ssh -J root@${var.ssh_jump_host} ${var.deploy_user}@${module.platform_vm.ip_address}
    Web UI:       http://${module.platform_vm.ip_address}
    API Health:   http://${module.platform_vm.ip_address}/api/health

    ============================================================
  EOT
}
