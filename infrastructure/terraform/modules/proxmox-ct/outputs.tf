output "ct_id" {
  description = "Container ID"
  value       = proxmox_virtual_environment_container.ct.vm_id
}

output "hostname" {
  description = "Container hostname"
  value       = var.hostname
}

output "ip_address" {
  description = "Container IP address"
  value       = split("/", var.ip_address)[0]
}
