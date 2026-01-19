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
