variable "vm_id" {
  description = "VM ID for triggering reprovisioning when VM is recreated"
  type        = string
}

variable "ssh_host" {
  description = "VM IP address"
  type        = string
}

variable "ssh_user" {
  description = "SSH user for VM"
  type        = string
  default     = "deploy"
}

variable "ssh_private_key_path" {
  description = "Path to SSH private key"
  type        = string
}

# Bastion
variable "bastion_host" {
  description = "Bastion/jump host IP"
  type        = string
  default     = null
}

variable "bastion_user" {
  description = "Bastion host user"
  type        = string
  default     = "root"
}

variable "bastion_private_key_path" {
  description = "Path to bastion SSH private key"
  type        = string
  default     = null
}

# PostgreSQL
variable "db_password" {
  description = "PostgreSQL password (legacy: prefer rendered file)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "db_password_file" {
  description = "Path to rendered OpenBao Agent PostgreSQL password file"
  type        = string
  default     = "/var/lib/openbao-agent/rendered/db-password"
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
  description = "Redis password (legacy: prefer rendered file)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "redis_password_file" {
  description = "Path to rendered OpenBao Agent Redis password file"
  type        = string
  default     = "/var/lib/openbao-agent/rendered/redis-password"
}

# JWT
variable "jwt_secret" {
  description = "JWT signing secret (legacy: prefer rendered file)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "jwt_secret_file" {
  description = "Path to rendered OpenBao Agent JWT secret file"
  type        = string
  default     = "/var/lib/openbao-agent/rendered/jwt-secret"
}

# Node.js
variable "node_version" {
  description = "Node.js version"
  type        = string
  default     = "20"
}

variable "app_dir" {
  description = "Application directory"
  type        = string
  default     = "/opt/apex-provisioner"
}

variable "api_port" {
  description = "API server port"
  type        = number
  default     = 3001
}

# Nginx
variable "domain" {
  description = "Domain for the platform"
  type        = string
  default     = "_"
}

# Terraform repo path
variable "terraform_repo_path" {
  description = "Path to oracle-apex-prod repo"
  type        = string
  default     = "/opt/oracle-apex-prod"
}

# Application source
variable "app_git_repo" {
  description = "Git repository URL for the application"
  type        = string
  default     = ""
}

variable "git_deploy_key" {
  description = "SSH private key for cloning private git repositories (deprecated, use git_deploy_key_base64 or rendered file)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "git_deploy_key_base64" {
  description = "Base64-encoded SSH private key for cloning private git repositories (deprecated, prefer rendered file)"
  type        = string
  sensitive   = true
  default     = ""
}

variable "git_deploy_key_file" {
  description = "Path to rendered OpenBao Agent SSH deploy key file"
  type        = string
  default     = "/var/lib/openbao-agent/rendered/git-deploy-key"
}

# Infisical configuration
variable "infisical_site_url" {
  description = "Infisical server URL"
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

# Proxmox configuration
variable "proxmox_endpoint" {
  description = "Proxmox API endpoint"
  type        = string
  default     = ""
}

variable "proxmox_api_token" {
  description = "Proxmox API token"
  type        = string
  sensitive   = true
  default     = ""
}

variable "proxmox_ssh_user" {
  description = "SSH user for Proxmox provisioning"
  type        = string
  default     = "root"
}

# Cloudflare tunnel
variable "cloudflare_tunnel_token" {
  description = "Cloudflare tunnel token for exposing the service"
  type        = string
  sensitive   = true
  default     = ""
}
