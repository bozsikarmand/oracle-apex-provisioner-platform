terraform {
  required_version = ">= 1.5.0"

  required_providers {
    proxmox = {
      source  = "bpg/proxmox"
      version = "~> 0.70"
    }
  }
}

provider "proxmox" {
  endpoint  = var.proxmox_endpoint
  api_token = var.proxmox_api_token
  insecure  = var.proxmox_insecure

  # SSH configuration for file operations (downloads, snippets)
  # Uses bastion_host IP - works for single-node or when all nodes share the same access point
  ssh {
    agent    = true
    username = var.bastion_user
  }
}

# Query available Proxmox nodes
data "proxmox_virtual_environment_nodes" "available" {}

locals {
  # Use specified target_node or first available node
  target_node = var.target_node != "" ? var.target_node : data.proxmox_virtual_environment_nodes.available.names[0]
}

# Cloud-init configuration
module "cloud_init" {
  source = "../../modules/cloud-init"

  hostname            = var.vm_name
  ssh_authorized_keys = [file(var.ssh_public_key_path)]
  username            = var.deploy_user
}

# Platform VM
module "platform_vm" {
  source = "../../../core/terraform/modules/proxmox-vm"

  vm_name     = var.vm_name
  vm_id       = var.vm_id
  target_node = local.target_node

  # Specs for the platform
  cpu_cores = var.cpu_cores
  memory_mb = var.memory_mb
  disk_size = var.disk_size

  # Networking - static IP or DHCP
  ip_address     = var.ip_address
  gateway        = var.gateway
  network_bridge = var.network_bridge
  dns_servers    = var.dns_servers

  # SSH jump host for private network
  ssh_jump_host    = var.bastion_host
  ssh_bastion_user = var.bastion_user

  # Cloud-init
  cloud_init_user      = var.deploy_user
  cloud_init_ssh_keys  = [file(var.ssh_public_key_path)]
  cloud_init_user_data = module.cloud_init.user_data

  # OS
  os_type    = var.os_type
  os_version = var.os_version

  # Pre-existing files (skip API-based uploads which fail due to Proxmox hostname issue)
  cloud_image_file_id = var.cloud_image_file_id
  cloud_init_file_id  = var.cloud_init_file_id

  # Storage
  storage_pool = var.storage_pool
}

# Provisioner module to install services
module "provisioner" {
  source = "../../modules/provisioner"

  depends_on = [module.platform_vm]

  vm_id                = module.platform_vm.vm_id
  ssh_host             = module.platform_vm.ip_address
  ssh_user             = var.deploy_user
  ssh_private_key_path = var.ssh_private_key_path

  # Optional bastion host
  bastion_host             = var.bastion_host
  bastion_user             = var.bastion_user
  bastion_private_key_path = var.bastion_private_key_path

  # Database
  db_password = var.db_password
  db_name     = var.db_name
  db_user     = var.db_user

  # Redis
  redis_password = var.redis_password

  # Application
  app_git_repo           = var.app_git_repo
  git_deploy_key         = var.git_deploy_key
  git_deploy_key_base64  = var.git_deploy_key_base64
  domain                 = var.domain
  node_version        = var.node_version
  api_port            = var.api_port
  terraform_repo_path = var.terraform_repo_path

  # Infisical configuration for runtime
  infisical_site_url      = var.infisical_site_url
  infisical_client_id     = var.infisical_client_id
  infisical_client_secret = var.infisical_client_secret

  # Proxmox configuration for provisioning
  proxmox_endpoint  = var.proxmox_endpoint
  proxmox_api_token = var.proxmox_api_token

  # Cloudflare tunnel
  cloudflare_tunnel_token = var.cloudflare_tunnel_token
}

# Outputs
output "platform_url" {
  description = "URL to access the platform"
  value       = "http://${module.platform_vm.ip_address}"
}

output "api_url" {
  description = "URL to access the API"
  value       = "http://${module.platform_vm.ip_address}:${var.api_port}"
}

output "ssh_command" {
  description = "SSH command to connect to the VM"
  value       = "ssh ${var.deploy_user}@${module.platform_vm.ip_address}"
}

output "vm_ip_address" {
  description = "IP address of the VM"
  value       = module.platform_vm.ip_address
}

output "vm_id" {
  description = "Proxmox VM ID"
  value       = module.platform_vm.vm_id
}
