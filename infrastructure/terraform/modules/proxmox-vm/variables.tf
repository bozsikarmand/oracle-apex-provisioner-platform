variable "vm_name" {
  description = "Name of the virtual machine"
  type        = string
}

variable "vm_id" {
  description = "Proxmox VM ID"
  type        = number
  default     = null
}

variable "target_node" {
  description = "Proxmox node to deploy VM on"
  type        = string
}

variable "description" {
  description = "VM description"
  type        = string
  default     = ""
}

variable "tags" {
  description = "Tags for the VM"
  type        = list(string)
  default     = []
}

# OS Selection
variable "os_type" {
  description = "Operating system type: almalinux, rocky, oracle"
  type        = string
  default     = "oracle"

  validation {
    condition     = contains(["almalinux", "rocky", "oracle"], var.os_type)
    error_message = "os_type must be one of: almalinux, rocky, oracle"
  }
}

variable "os_version" {
  description = "Operating system version: 9, 10"
  type        = string
  default     = "9"
}

variable "cloud_image_urls" {
  description = "Cloud image URLs for each OS type and version"
  type        = map(map(string))
  default = {
    almalinux = {
      "9"  = "https://repo.almalinux.org/almalinux/9/cloud/x86_64/images/AlmaLinux-9-GenericCloud-latest.x86_64.qcow2"
      "10" = "https://repo.almalinux.org/almalinux/10/cloud/x86_64/images/AlmaLinux-10-GenericCloud-latest.x86_64.qcow2"
    }
    rocky = {
      "9"  = "https://download.rockylinux.org/pub/rocky/9/images/x86_64/Rocky-9-GenericCloud-Base.latest.x86_64.qcow2"
      "10" = "https://download.rockylinux.org/pub/rocky/10/images/x86_64/Rocky-10-GenericCloud-Base.latest.x86_64.qcow2"
    }
    oracle = {
      "9"  = "https://yum.oracle.com/templates/OracleLinux/OL9/u6/x86_64/OL9U6_x86_64-kvm-b265.qcow2"
      "10" = "https://yum.oracle.com/templates/OracleLinux/OL10/u0/x86_64/OL10U0_x86_64-kvm-b108.qcow2"
    }
  }
}

variable "clone_template" {
  description = "VM ID of template to clone from"
  type        = string
  default     = null
}

# Hardware
variable "cpu_cores" {
  description = "Number of CPU cores"
  type        = number
  default     = 2
}

variable "cpu_sockets" {
  description = "Number of CPU sockets"
  type        = number
  default     = 1
}

variable "cpu_type" {
  description = "CPU type"
  type        = string
  default     = "host"
}

variable "memory_mb" {
  description = "Memory in MB"
  type        = number
  default     = 2048
}

variable "balloon_memory" {
  description = "Minimum memory for ballooning (0 to disable)"
  type        = number
  default     = 0
}

# Storage
variable "storage_pool" {
  description = "Proxmox storage pool for VM disk"
  type        = string
  default     = "local-lvm"
}

variable "disk_size" {
  description = "Boot disk size (e.g., '40G')"
  type        = string
  default     = "40G"
}

variable "disk_type" {
  description = "Disk type: virtio, scsi, sata"
  type        = string
  default     = "virtio"
}

variable "disk_ssd" {
  description = "Enable SSD emulation"
  type        = bool
  default     = true
}

variable "disk_discard" {
  description = "Enable discard/trim support"
  type        = bool
  default     = true
}

variable "disk_iothread" {
  description = "Enable IO thread for virtio disks"
  type        = bool
  default     = true
}

# Network
variable "network_bridge" {
  description = "Network bridge"
  type        = string
  default     = "vmbr0"
}

variable "network_model" {
  description = "Network model"
  type        = string
  default     = "virtio"
}

variable "network_vlan" {
  description = "VLAN tag"
  type        = number
  default     = null
}

variable "ip_address" {
  description = "Static IP address with CIDR or 'dhcp'"
  type        = string
  default     = "dhcp"
}

variable "gateway" {
  description = "Gateway IP address"
  type        = string
  default     = null
}

variable "dns_servers" {
  description = "DNS servers"
  type        = list(string)
  default     = ["1.1.1.1", "8.8.8.8"]
}

variable "search_domain" {
  description = "DNS search domain"
  type        = string
  default     = ""
}

# Cloud-init
variable "cloud_init_user" {
  description = "Cloud-init default user"
  type        = string
  default     = "deploy"
}

variable "cloud_init_ssh_keys" {
  description = "SSH public keys for cloud-init user"
  type        = list(string)
}

variable "cloud_init_user_data" {
  description = "Cloud-init user data (YAML)"
  type        = string
  default     = null
}

variable "cloud_init_datastore" {
  description = "Datastore for cloud-init snippets"
  type        = string
  default     = "local"
}

variable "cloud_init_file_id" {
  description = "Pre-existing cloud-init snippet file ID (e.g., local:snippets/vm-cloud-init.yaml). If set, skips uploading."
  type        = string
  default     = null
}

variable "cloud_image_datastore" {
  description = "Datastore for cloud images"
  type        = string
  default     = "local"
}

variable "cloud_image_file_id" {
  description = "Pre-existing cloud image file ID (e.g., local:iso/image.img). If set, skips downloading."
  type        = string
  default     = null
}

# QEMU Agent
variable "qemu_agent" {
  description = "Enable QEMU guest agent"
  type        = bool
  default     = true
}

# Boot
variable "onboot" {
  description = "Start VM on boot"
  type        = bool
  default     = true
}

# Startup
variable "startup_order" {
  description = "Startup order"
  type        = number
  default     = 100
}

variable "startup_delay" {
  description = "Startup delay in seconds"
  type        = number
  default     = 0
}

# Protection
variable "protection" {
  description = "Enable VM protection"
  type        = bool
  default     = false
}

# Hugepages
variable "hugepages" {
  description = "Enable hugepages"
  type        = string
  default     = ""
}

# SSH
variable "ssh_jump_host" {
  description = "SSH jump host for private network access"
  type        = string
  default     = null
}

variable "ssh_private_key_path" {
  description = "Path to SSH private key"
  type        = string
  default     = "~/.ssh/id_rsa"
}

variable "ssh_bastion_user" {
  description = "SSH user for bastion host"
  type        = string
  default     = "root"
}
