output "app_url" {
  description = "Application URL"
  value       = "http://${var.ct_ip}"
}

output "api_url" {
  description = "API URL"
  value       = "http://${var.ct_ip}:${var.api_port}"
}

output "app_dir" {
  description = "Application directory on the container"
  value       = var.app_dir
}
