# Provisioner Module
# Configures the APEX Provisioner Platform CT with all required services

terraform {
  required_providers {
    null = {
      source  = "hashicorp/null"
      version = ">= 3.0.0"
    }
  }
}

locals {
  ssh_connection = {
    type        = "ssh"
    user        = "root"
    host        = var.ct_ip
    private_key = var.ssh_private_key
    timeout     = "5m"
  }
}

# Copy provisioning scripts
resource "null_resource" "copy_scripts" {
  connection {
    type        = local.ssh_connection.type
    user        = local.ssh_connection.user
    host        = local.ssh_connection.host
    private_key = local.ssh_connection.private_key
    timeout     = local.ssh_connection.timeout
  }

  provisioner "file" {
    source      = "${path.module}/scripts/"
    destination = "/tmp/provisioner-scripts"
  }

  provisioner "remote-exec" {
    inline = [
      "chmod +x /tmp/provisioner-scripts/*.sh"
    ]
  }
}

# Install PostgreSQL
resource "null_resource" "install_postgresql" {
  depends_on = [null_resource.copy_scripts]

  connection {
    type        = local.ssh_connection.type
    user        = local.ssh_connection.user
    host        = local.ssh_connection.host
    private_key = local.ssh_connection.private_key
    timeout     = local.ssh_connection.timeout
  }

  provisioner "remote-exec" {
    inline = [
      "export DB_PASSWORD='${var.db_password}'",
      "export DB_NAME='${var.db_name}'",
      "export DB_USER='${var.db_user}'",
      "/tmp/provisioner-scripts/install-postgresql.sh"
    ]
  }
}

# Install Redis
resource "null_resource" "install_redis" {
  depends_on = [null_resource.copy_scripts]

  connection {
    type        = local.ssh_connection.type
    user        = local.ssh_connection.user
    host        = local.ssh_connection.host
    private_key = local.ssh_connection.private_key
    timeout     = local.ssh_connection.timeout
  }

  provisioner "remote-exec" {
    inline = [
      "export REDIS_PASSWORD='${var.redis_password}'",
      "/tmp/provisioner-scripts/install-redis.sh"
    ]
  }
}

# Install Node.js and application
resource "null_resource" "install_nodejs" {
  depends_on = [
    null_resource.install_postgresql,
    null_resource.install_redis
  ]

  connection {
    type        = local.ssh_connection.type
    user        = local.ssh_connection.user
    host        = local.ssh_connection.host
    private_key = local.ssh_connection.private_key
    timeout     = local.ssh_connection.timeout
  }

  provisioner "remote-exec" {
    inline = [
      "export APP_DIR='${var.app_dir}'",
      "export NODE_VERSION='${var.node_version}'",
      "/tmp/provisioner-scripts/install-nodejs.sh"
    ]
  }
}

# Install Nginx
resource "null_resource" "install_nginx" {
  depends_on = [null_resource.install_nodejs]

  connection {
    type        = local.ssh_connection.type
    user        = local.ssh_connection.user
    host        = local.ssh_connection.host
    private_key = local.ssh_connection.private_key
    timeout     = local.ssh_connection.timeout
  }

  provisioner "remote-exec" {
    inline = [
      "export DOMAIN='${var.domain}'",
      "export API_PORT='${var.api_port}'",
      "/tmp/provisioner-scripts/install-nginx.sh"
    ]
  }
}

# Deploy application
resource "null_resource" "deploy_app" {
  depends_on = [null_resource.install_nginx]

  connection {
    type        = local.ssh_connection.type
    user        = local.ssh_connection.user
    host        = local.ssh_connection.host
    private_key = local.ssh_connection.private_key
    timeout     = local.ssh_connection.timeout
  }

  provisioner "remote-exec" {
    inline = [
      "export APP_DIR='${var.app_dir}'",
      "export DB_PASSWORD='${var.db_password}'",
      "export DB_NAME='${var.db_name}'",
      "export DB_USER='${var.db_user}'",
      "export REDIS_PASSWORD='${var.redis_password}'",
      "export API_PORT='${var.api_port}'",
      "export TERRAFORM_REPO_PATH='${var.terraform_repo_path}'",
      "/tmp/provisioner-scripts/deploy-app.sh"
    ]
  }
}

# Cleanup
resource "null_resource" "cleanup" {
  depends_on = [null_resource.deploy_app]

  connection {
    type        = local.ssh_connection.type
    user        = local.ssh_connection.user
    host        = local.ssh_connection.host
    private_key = local.ssh_connection.private_key
    timeout     = local.ssh_connection.timeout
  }

  provisioner "remote-exec" {
    inline = [
      "rm -rf /tmp/provisioner-scripts"
    ]
  }
}
