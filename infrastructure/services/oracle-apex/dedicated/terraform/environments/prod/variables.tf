################################################################################
# Proxmox Configuration
################################################################################

variable "proxmox_endpoint" {
  description = "Proxmox API endpoint (e.g., https://proxmox.local:8006)"
  type        = string
}

## proxmox_api_token is now read from OpenBao (secret/oracle-apex-prod)

variable "proxmox_insecure" {
  description = "Skip TLS verification (set to false in production with proper certificates)"
  type        = bool
  default     = false
}

variable "proxmox_tls_ca_cert_path" {
  description = "Path to Proxmox TLS CA certificate for verification (optional)"
  type        = string
  default     = null
}

variable "proxmox_node" {
  description = "Proxmox node name"
  type        = string
}

variable "proxmox_ssh_user" {
  description = "SSH user for Proxmox node (used as bastion/jump host)"
  type        = string
  default     = "terraform"
}

################################################################################
# VM Configuration - Common
################################################################################

variable "vm_name_prefix" {
  description = "Prefix for VM names (e.g., apex-prod -> apex-prod-db, apex-prod-web)"
  type        = string
  default     = "apex-prod"
}

variable "vm_id_db" {
  description = "VM ID for Database VM"
  type        = number
  default     = null
}

variable "vm_id_web" {
  description = "VM ID for Web VM"
  type        = number
  default     = null
}

variable "os_type" {
  description = "Operating system type: almalinux, rocky, oracle"
  type        = string
  default     = "almalinux"
}

variable "os_version" {
  description = "Operating system version: 9, 10"
  type        = string
  default     = "10"
}

variable "storage_pool" {
  description = "Proxmox storage pool for all VMs"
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

################################################################################
# Database VM Hardware
################################################################################

variable "db_cpu_cores" {
  description = "Number of CPU cores for Database VM"
  type        = number
  default     = 4
}

variable "db_memory_mb" {
  description = "Memory in MB for Database VM (minimum 16384 recommended for Oracle)"
  type        = number
  default     = 16384
}

variable "db_disk_size" {
  description = "Boot disk size for Database VM"
  type        = string
  default     = "50G"
}

variable "db_data_disk_size" {
  description = "Data disk size for Oracle data files"
  type        = string
  default     = "100G"
}

################################################################################
# Web VM Hardware
################################################################################

variable "web_cpu_cores" {
  description = "Number of CPU cores for Web VM"
  type        = number
  default     = 2
}

variable "web_memory_mb" {
  description = "Memory in MB for Web VM"
  type        = number
  default     = 4096
}

variable "web_disk_size" {
  description = "Boot disk size for Web VM"
  type        = string
  default     = "30G"
}

################################################################################
# Network Configuration
################################################################################

variable "private_network_bridge" {
  description = "Private network bridge for inter-VM communication"
  type        = string
  default     = "vmbr1"
}

variable "private_network_subnet" {
  description = "Private network subnet in CIDR notation"
  type        = string
  default     = "10.10.100.0/24"
}

variable "private_network_gateway" {
  description = "Private network gateway"
  type        = string
  default     = null
}

variable "dns_servers" {
  description = "DNS servers"
  type        = list(string)
  default     = ["1.1.1.1", "8.8.8.8"]
}

################################################################################
# SSH Configuration
################################################################################

variable "ssh_user" {
  description = "SSH username for all VMs"
  type        = string
  default     = "deploy"
}

variable "ssh_public_key_path" {
  description = "Path to SSH public key"
  type        = string
  default     = "~/.ssh/id_rsa.pub"
}

variable "ssh_private_key_path" {
  description = "Path to SSH private key"
  type        = string
  default     = "~/.ssh/id_rsa"
}

variable "deploy_password_hash" {
  description = "Hashed password for deploy user (optional)"
  type        = string
  sensitive   = true
  default     = null
}

################################################################################
# Oracle Database Configuration
################################################################################

variable "oracle_version" {
  description = "Oracle Database version: 19c, 21c, 23ai, 26ai"
  type        = string
  default     = "26ai"
}

variable "oracle_edition" {
  description = "Oracle edition: free, xe, ee, se2"
  type        = string
  default     = "free"
}

variable "oracle_sid" {
  description = "Oracle SID"
  type        = string
  default     = "FREE"
}

variable "oracle_pdb" {
  description = "Oracle PDB name"
  type        = string
  default     = "FREEPDB1"
}

variable "oracle_charset" {
  description = "Oracle character set"
  type        = string
  default     = "AL32UTF8"
}

################################################################################
# Secrets - Managed via OpenBao (secret/oracle-apex-prod)
# Required: proxmox-api-token, oracle-sys-password, apex-admin-password,
#           apex-public-user-password, ords-public-user-password
# Optional: oracle-workspace-name, oracle-workspace-password,
#           oracle-dev-username, oracle-dev-password,
#           oracle-lib-password, oracle-lib-log-password,
#           portfolio-schema-password
################################################################################

## apex_dev_email is now read from OpenBao (secret/oracle-apex-prod)

################################################################################
# APEX Configuration
################################################################################

variable "apex_version" {
  description = "APEX version"
  type        = string
  default     = "24.2"
}

## apex_admin_email is now read from OpenBao (secret/oracle-apex-prod)

################################################################################
# ORDS Configuration
################################################################################

variable "ords_version" {
  description = "ORDS version"
  type        = string
  default     = "25.1"
}

################################################################################
# Tomcat Configuration
################################################################################

variable "tomcat_version" {
  description = "Tomcat version (9.0.x required for ORDS)"
  type        = string
  default     = "9.0.113"
}

################################################################################
# Domain Configuration
################################################################################

variable "domain" {
  description = "Domain name for the application (e.g., apex.example.com)"
  type        = string
}

################################################################################
# Misc
################################################################################

variable "timezone" {
  description = "Timezone for all VMs"
  type        = string
  default     = "Europe/Budapest"
}

################################################################################
# Landing Page Configuration
################################################################################

variable "enable_landing_page" {
  description = "Enable static landing page on public URL"
  type        = bool
  default     = false
}
