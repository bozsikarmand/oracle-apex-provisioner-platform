# =============================================================================
# Proxmox Configuration
# =============================================================================

variable "proxmox_endpoint" {
  description = "Proxmox API endpoint"
  type        = string
}

variable "proxmox_api_token" {
  description = "Proxmox API token"
  type        = string
  sensitive   = true
}

variable "proxmox_insecure" {
  description = "Skip TLS verification"
  type        = bool
  default     = true
}

variable "proxmox_ssh_user" {
  description = "SSH user for Proxmox host"
  type        = string
  default     = "root"
}

variable "proxmox_node" {
  description = "Proxmox node name"
  type        = string
}

# =============================================================================
# SSH Configuration
# =============================================================================

variable "ssh_private_key_path" {
  description = "Path to SSH private key"
  type        = string
  default     = "~/.ssh/id_rsa"
}

variable "ssh_public_key_path" {
  description = "Path to SSH public key"
  type        = string
  default     = "~/.ssh/id_rsa.pub"
}

variable "ssh_jump_host" {
  description = "SSH jump host"
  type        = string
  default     = null
}

variable "ssh_bastion_key_path" {
  description = "Path to SSH private key for bastion"
  type        = string
  default     = null
}

variable "deploy_user" {
  description = "Deploy user name"
  type        = string
  default     = "deploy"
}

# =============================================================================
# VM Configuration
# =============================================================================

variable "vm_id" {
  description = "VM ID"
  type        = number
  default     = 115
}

variable "hostname" {
  description = "VM hostname"
  type        = string
  default     = "apex-provisioner"
}

variable "cpu_cores" {
  description = "Number of CPU cores"
  type        = number
  default     = 2
}

variable "memory_mb" {
  description = "Memory in MB"
  type        = number
  default     = 2048
}

variable "disk_size" {
  description = "Disk size"
  type        = string
  default     = "40G"
}

# =============================================================================
# Network Configuration
# =============================================================================

variable "network_bridge" {
  description = "Network bridge"
  type        = string
  default     = "vmbr1"
}

variable "ip_address" {
  description = "Static IP with CIDR"
  type        = string
  default     = "192.168.100.15/24"
}

variable "gateway" {
  description = "Network gateway"
  type        = string
}

variable "dns_servers" {
  description = "DNS servers"
  type        = list(string)
  default     = ["1.1.1.1", "8.8.8.8"]
}

variable "domain" {
  description = "Domain for the platform"
  type        = string
  default     = "_"
}

# =============================================================================
# Storage Configuration
# =============================================================================

variable "storage_pool" {
  description = "Proxmox storage pool"
  type        = string
  default     = "local-lvm"
}

variable "cloud_init_datastore" {
  description = "Datastore for cloud-init snippets"
  type        = string
  default     = "local"
}

variable "cloud_image_datastore" {
  description = "Datastore for cloud images"
  type        = string
  default     = "local"
}

# =============================================================================
# OS Configuration
# =============================================================================

variable "os_type" {
  description = "Operating system type"
  type        = string
  default     = "oracle"
}

variable "os_version" {
  description = "Operating system version"
  type        = string
  default     = "9"
}

# =============================================================================
# Database Configuration (passwords from Infisical)
# =============================================================================

variable "db_name" {
  description = "PostgreSQL database name"
  type        = string
  default     = "apex_provisioner"
}

variable "db_user" {
  description = "PostgreSQL user"
  type        = string
  default     = "provisioner"
}

# =============================================================================
# Application Configuration
# =============================================================================

variable "terraform_repo_path" {
  description = "Path to oracle-apex-prod repo on the VM"
  type        = string
  default     = "/opt/oracle-apex-prod"
}

variable "app_git_repo" {
  description = "Git repository URL for the application"
  type        = string
  default     = ""
}
