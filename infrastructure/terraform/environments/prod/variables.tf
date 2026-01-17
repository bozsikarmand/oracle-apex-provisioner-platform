# Proxmox connection
variable "proxmox_endpoint" {
  description = "Proxmox API endpoint (e.g., https://proxmox.local:8006)"
  type        = string
}

variable "proxmox_api_token" {
  description = "Proxmox API token (format: user@realm!tokenid=secret)"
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
  default     = "pve"
}

# Container settings
variable "ct_id" {
  description = "Container ID"
  type        = number
  default     = 100
}

variable "hostname" {
  description = "Container hostname"
  type        = string
  default     = "apex-provisioner"
}

variable "ct_template" {
  description = "LXC template file ID"
  type        = string
  default     = "local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst"
}

# Resources
variable "cpu_cores" {
  description = "Number of CPU cores"
  type        = number
  default     = 2
}

variable "memory_mb" {
  description = "Memory in MB"
  type        = number
  default     = 1024
}

variable "swap_mb" {
  description = "Swap in MB"
  type        = number
  default     = 512
}

variable "disk_size_gb" {
  description = "Disk size in GB"
  type        = number
  default     = 16
}

variable "storage" {
  description = "Storage pool"
  type        = string
  default     = "local-lvm"
}

# Network
variable "network_bridge" {
  description = "Network bridge"
  type        = string
  default     = "vmbr0"
}

variable "ip_address" {
  description = "Static IP with CIDR"
  type        = string
  default     = "192.168.100.5/24"
}

variable "gateway" {
  description = "Network gateway"
  type        = string
  default     = "192.168.100.1"
}

variable "dns_servers" {
  description = "DNS servers"
  type        = list(string)
  default     = ["8.8.8.8", "8.8.4.4"]
}

variable "domain" {
  description = "Domain for the platform"
  type        = string
  default     = "_"
}

# SSH access
variable "ssh_public_keys" {
  description = "SSH public keys"
  type        = list(string)
  default     = []
}

variable "ssh_private_key" {
  description = "SSH private key for provisioning"
  type        = string
  sensitive   = true
}

variable "root_password" {
  description = "Root password for container"
  type        = string
  sensitive   = true
}

# Database
variable "db_password" {
  description = "PostgreSQL password"
  type        = string
  sensitive   = true
}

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

# Redis
variable "redis_password" {
  description = "Redis password"
  type        = string
  sensitive   = true
}

# Terraform repo for tenant provisioning
variable "terraform_repo_path" {
  description = "Path to oracle-apex-prod repo"
  type        = string
  default     = "/opt/oracle-apex-prod"
}
