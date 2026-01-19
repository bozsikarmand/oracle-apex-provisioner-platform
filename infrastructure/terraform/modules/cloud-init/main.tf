# Cloud-init configuration for APEX Provisioner Platform (Oracle Linux 9)

variable "hostname" {
  description = "VM hostname"
  type        = string
}

variable "username" {
  description = "Default user name"
  type        = string
  default     = "deploy"
}

variable "ssh_authorized_keys" {
  description = "SSH public keys"
  type        = list(string)
}

variable "os_type" {
  description = "Operating system type"
  type        = string
  default     = "oracle"
}

locals {
  user_data = <<-CLOUDINIT
#cloud-config
hostname: ${var.hostname}
fqdn: ${var.hostname}
manage_etc_hosts: true

users:
  - name: ${var.username}
    groups: wheel
    sudo: ALL=(ALL) NOPASSWD:ALL
    shell: /bin/bash
    ssh_authorized_keys:
%{for key in var.ssh_authorized_keys~}
      - ${key}
%{endfor~}

package_update: true
package_upgrade: true

packages:
  - qemu-guest-agent
  - vim
  - curl
  - wget
  - git
  - tar
  - unzip

runcmd:
  # Enable and start QEMU guest agent
  - systemctl enable qemu-guest-agent
  - systemctl start qemu-guest-agent
  # Configure firewall
  - firewall-cmd --permanent --add-service=http
  - firewall-cmd --reload
  # Signal cloud-init completion
  - touch /var/lib/cloud/instance/boot-finished

final_message: "APEX Provisioner Platform VM ready after $UPTIME seconds"
CLOUDINIT
}

output "user_data" {
  description = "Cloud-init user data"
  value       = local.user_data
}
