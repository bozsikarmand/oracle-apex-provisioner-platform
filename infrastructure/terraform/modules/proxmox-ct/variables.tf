variable "proxmox_node" {
  description = "Proxmox node name"
  type        = string
  default     = "pve"
}

variable "ct_id" {
  description = "Container ID"
  type        = number
}

variable "hostname" {
  description = "Container hostname"
  type        = string
}

variable "description" {
  description = "Container description"
  type        = string
  default     = "APEX Provisioner Platform"
}

variable "template_file_id" {
  description = "Proxmox template file ID (e.g., local:vztmpl/ubuntu-24.04-standard_24.04-2_amd64.tar.zst)"
  type        = string
}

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
  description = "Root disk size in GB"
  type        = number
  default     = 16
}

variable "storage" {
  description = "Storage pool for container disk"
  type        = string
  default     = "local-lvm"
}

variable "network_bridge" {
  description = "Network bridge"
  type        = string
  default     = "vmbr0"
}

variable "ip_address" {
  description = "Static IP address with CIDR (e.g., 192.168.100.5/24)"
  type        = string
}

variable "gateway" {
  description = "Network gateway"
  type        = string
}

variable "dns_servers" {
  description = "DNS servers"
  type        = list(string)
  default     = ["8.8.8.8", "8.8.4.4"]
}

variable "ssh_public_keys" {
  description = "SSH public keys for root access"
  type        = list(string)
  default     = []
}

variable "root_password" {
  description = "Root password for container"
  type        = string
  sensitive   = true
}

variable "start_on_boot" {
  description = "Start container on boot"
  type        = bool
  default     = true
}

variable "firewall_enabled" {
  description = "Enable Proxmox firewall"
  type        = bool
  default     = false
}

variable "nesting_enabled" {
  description = "Enable nesting (for Docker inside CT)"
  type        = bool
  default     = false
}
