output "vm_id" {
  description = "Proxmox VM ID"
  value       = proxmox_virtual_environment_vm.vm.vm_id
}

output "vm_name" {
  description = "VM name"
  value       = proxmox_virtual_environment_vm.vm.name
}

output "ip_address" {
  description = "VM IP address"
  value       = local.vm_ip
}

output "ssh_user" {
  description = "SSH username"
  value       = var.cloud_init_user
}

output "ssh_connection" {
  description = "SSH connection string"
  value       = "${var.cloud_init_user}@${local.vm_ip}"
}
