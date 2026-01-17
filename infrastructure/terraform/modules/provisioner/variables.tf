variable "ct_ip" {
  description = "Container IP address"
  type        = string
}

variable "ssh_private_key" {
  description = "SSH private key for connection"
  type        = string
  sensitive   = true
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
  description = "Domain for the platform (or IP)"
  type        = string
  default     = "_"
}

# Terraform repo path for provisioning tenant environments
variable "terraform_repo_path" {
  description = "Path to oracle-apex-prod repo for tenant provisioning"
  type        = string
  default     = "/opt/oracle-apex-prod"
}
