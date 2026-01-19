output "app_url" {
  description = "Application URL"
  value       = "http://${var.ssh_host}"
}

output "api_url" {
  description = "API URL"
  value       = "http://${var.ssh_host}:${var.api_port}"
}

output "app_dir" {
  description = "Application directory on the VM"
  value       = var.app_dir
}
