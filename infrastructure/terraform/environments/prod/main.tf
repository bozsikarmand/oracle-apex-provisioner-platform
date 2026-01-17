# APEX Provisioner Platform - Production Environment
#
# This creates an LXC container on Proxmox with:
# - PostgreSQL 16
# - Redis 7
# - Node.js 20 + PM2
# - Nginx reverse proxy

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    proxmox = {
      source  = "bpg/proxmox"
      version = ">= 0.50.0"
    }
  }
}

# Proxmox provider configuration
provider "proxmox" {
  endpoint = var.proxmox_endpoint
  api_token = var.proxmox_api_token
  insecure = var.proxmox_insecure

  ssh {
    agent    = true
    username = var.proxmox_ssh_user
  }
}

# LXC Container
module "platform_ct" {
  source = "../../modules/proxmox-ct"

  proxmox_node     = var.proxmox_node
  ct_id            = var.ct_id
  hostname         = var.hostname
  description      = "APEX Provisioner Platform - Self-service Oracle APEX deployment"

  template_file_id = var.ct_template

  cpu_cores    = var.cpu_cores
  memory_mb    = var.memory_mb
  swap_mb      = var.swap_mb
  disk_size_gb = var.disk_size_gb
  storage      = var.storage

  network_bridge = var.network_bridge
  ip_address     = var.ip_address
  gateway        = var.gateway
  dns_servers    = var.dns_servers

  ssh_public_keys = var.ssh_public_keys
  root_password   = var.root_password

  start_on_boot   = true
  nesting_enabled = false
}

# Provision the container with required services
module "provisioner" {
  source = "../../modules/provisioner"

  depends_on = [module.platform_ct]

  ct_ip           = module.platform_ct.ip_address
  ssh_private_key = var.ssh_private_key

  # PostgreSQL
  db_password = var.db_password
  db_name     = var.db_name
  db_user     = var.db_user

  # Redis
  redis_password = var.redis_password

  # Application
  node_version        = "20"
  app_dir             = "/opt/apex-provisioner"
  api_port            = 3001
  domain              = var.domain
  terraform_repo_path = var.terraform_repo_path
}
