output "ct_id" {
  description = "Container ID"
  value       = module.platform_ct.ct_id
}

output "ct_hostname" {
  description = "Container hostname"
  value       = module.platform_ct.hostname
}

output "ct_ip" {
  description = "Container IP address"
  value       = module.platform_ct.ip_address
}

output "app_url" {
  description = "Application URL"
  value       = module.provisioner.app_url
}

output "api_url" {
  description = "API URL"
  value       = module.provisioner.api_url
}
