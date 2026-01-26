# ============================================
# Proxmox Configuration
# ============================================

variable "proxmox_endpoint" {
  description = "Proxmox API endpoint URL"
  type        = string
}

variable "proxmox_api_token" {
  description = "Proxmox API token (format: user@realm!tokenid=secret)"
  type        = string
  sensitive   = true
}

variable "proxmox_insecure" {
  description = "Allow insecure TLS connections to Proxmox"
  type        = bool
  default     = true
}

variable "target_node" {
  description = "Proxmox node to deploy the VM on"
  type        = string
  default     = "pve"
}

# ============================================
# VM Configuration
# ============================================

variable "vm_name" {
  description = "Name of the VM"
  type        = string
  default     = "apex-provisioner"
}

variable "vm_id" {
  description = "Proxmox VM ID (0 for auto-assign)"
  type        = number
  default     = 0
}

variable "cpu_cores" {
  description = "Number of CPU cores"
  type        = number
  default     = 2
}

variable "memory_mb" {
  description = "Memory in MB"
  type        = number
  default     = 8192
}

variable "disk_size" {
  description = "Disk size (e.g., 40G)"
  type        = string
  default     = "40G"
}

variable "storage_pool" {
  description = "Proxmox storage pool for VM disk"
  type        = string
  default     = "local-lvm"
}

variable "cloud_image_file_id" {
  description = "Pre-existing cloud image file ID (e.g., local:iso/image.img). If set, skips API-based download."
  type        = string
  default     = null
}

variable "cloud_init_file_id" {
  description = "Pre-existing cloud-init snippet file ID (e.g., local:snippets/vm.yaml). If set, skips API-based upload."
  type        = string
  default     = null
}

# ============================================
# Network Configuration
# ============================================

variable "ip_address" {
  description = "Static IP address with CIDR (e.g., 192.168.100.15/24) or 'dhcp'"
  type        = string
  default     = "dhcp"
}

variable "gateway" {
  description = "Gateway IP address (required for static IP)"
  type        = string
  default     = null
}

variable "network_bridge" {
  description = "Proxmox network bridge"
  type        = string
  default     = "vmbr0"
}

variable "dns_servers" {
  description = "DNS servers"
  type        = list(string)
  default     = ["1.1.1.1", "8.8.8.8"]
}

variable "os_type" {
  description = "Operating system type (oracle, rocky, alma)"
  type        = string
  default     = "oracle"
}

variable "os_version" {
  description = "Operating system version"
  type        = string
  default     = "9"
}

# ============================================
# SSH Configuration
# ============================================

variable "deploy_user" {
  description = "Username for the deploy user"
  type        = string
  default     = "deploy"
}

variable "ssh_public_key_path" {
  description = "Path to SSH public key file"
  type        = string
  default     = "~/.ssh/id_rsa.pub"
}

variable "ssh_private_key_path" {
  description = "Path to SSH private key file"
  type        = string
  default     = "~/.ssh/id_rsa"
}

# ============================================
# Bastion Host (Optional)
# ============================================

variable "bastion_host" {
  description = "Bastion/jump host IP address (optional)"
  type        = string
  default     = null
}

variable "bastion_user" {
  description = "Bastion host username"
  type        = string
  default     = "root"
}

variable "bastion_private_key_path" {
  description = "Path to bastion host SSH private key"
  type        = string
  default     = null
}

# ============================================
# Database Configuration
# ============================================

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
  description = "PostgreSQL username"
  type        = string
  default     = "provisioner"
}

# ============================================
# Redis Configuration
# ============================================

variable "redis_password" {
  description = "Redis password (optional, leave empty for no auth)"
  type        = string
  sensitive   = true
  default     = ""
}

# ============================================
# Application Configuration
# ============================================

variable "app_git_repo" {
  description = "Git repository URL for the application"
  type        = string
  default     = "https://github.com/user/apex-provisioner-platform.git"
}

variable "git_deploy_key" {
  description = "SSH deploy key for private git repository (deprecated, use git_deploy_key_base64)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "git_deploy_key_base64" {
  description = "Base64-encoded SSH deploy key for private git repository"
  type        = string
  sensitive   = true
  default     = ""
}

variable "domain" {
  description = "Domain for the application (use _ for no domain)"
  type        = string
  default     = "_"
}

variable "node_version" {
  description = "Node.js version to install"
  type        = string
  default     = "20"
}

variable "api_port" {
  description = "API server port"
  type        = number
  default     = 3001
}

variable "terraform_repo_path" {
  description = "Path to the oracle-apex-prod repository on the VM"
  type        = string
  default     = "/opt/oracle-apex-prod"
}

# ============================================
# Infisical Configuration
# ============================================

variable "infisical_site_url" {
  description = "Infisical server URL (e.g., http://192.168.100.12:8080)"
  type        = string
  default     = ""
}

variable "infisical_client_id" {
  description = "Infisical Machine Identity client ID"
  type        = string
  sensitive   = true
  default     = ""
}

variable "infisical_client_secret" {
  description = "Infisical Machine Identity client secret"
  type        = string
  sensitive   = true
  default     = ""
}

# ============================================
# Cloudflare Tunnel Configuration
# ============================================

variable "cloudflare_tunnel_token" {
  description = "Cloudflare tunnel token for public access"
  type        = string
  sensitive   = true
  default     = ""
}
