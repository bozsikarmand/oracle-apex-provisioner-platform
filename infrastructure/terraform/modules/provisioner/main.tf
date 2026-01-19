# Provisioner Module
# Configures the APEX Provisioner Platform VM with all required services

terraform {
  required_providers {
    null = {
      source  = "hashicorp/null"
      version = ">= 3.0.0"
    }
  }
}

locals {
  bastion_key_path = var.bastion_private_key_path != null ? var.bastion_private_key_path : var.ssh_private_key_path
}

# Wait for cloud-init to complete
resource "null_resource" "wait_for_cloud_init" {
  connection {
    type    = "ssh"
    host    = var.ssh_host
    user    = var.ssh_user
    agent   = true
    timeout = "10m"

    bastion_host = var.bastion_host
    bastion_user = var.bastion_user
  }

  provisioner "remote-exec" {
    inline = [
      "echo 'Waiting for cloud-init to complete...'",
      "sudo cloud-init status --wait || true",
      "echo 'Cloud-init completed'"
    ]
  }
}

# Copy provisioning scripts
resource "null_resource" "upload_scripts" {
  depends_on = [null_resource.wait_for_cloud_init]

  connection {
    type        = "ssh"
    host        = var.ssh_host
    user        = var.ssh_user
    agent       = true
    timeout     = "5m"

    bastion_host        = var.bastion_host
    bastion_user        = var.bastion_user
      }

  provisioner "remote-exec" {
    inline = [
      "sudo mkdir -p /opt/install/scripts",
      "sudo chown -R ${var.ssh_user}:${var.ssh_user} /opt/install"
    ]
  }

  provisioner "file" {
    source      = "${path.module}/scripts/"
    destination = "/opt/install/scripts"
  }

  provisioner "remote-exec" {
    inline = [
      "chmod +x /opt/install/scripts/*.sh"
    ]
  }
}

# Install PostgreSQL
resource "null_resource" "install_postgresql" {
  depends_on = [null_resource.upload_scripts]

  connection {
    type        = "ssh"
    host        = var.ssh_host
    user        = var.ssh_user
    agent       = true
    timeout     = "10m"

    bastion_host        = var.bastion_host
    bastion_user        = var.bastion_user
      }

  provisioner "remote-exec" {
    inline = [
      "export DB_PASSWORD='${var.db_password}'",
      "export DB_NAME='${var.db_name}'",
      "export DB_USER='${var.db_user}'",
      "sudo -E /opt/install/scripts/install-postgresql.sh"
    ]
  }
}

# Install Redis
resource "null_resource" "install_redis" {
  depends_on = [null_resource.upload_scripts]

  connection {
    type        = "ssh"
    host        = var.ssh_host
    user        = var.ssh_user
    agent       = true
    timeout     = "10m"

    bastion_host        = var.bastion_host
    bastion_user        = var.bastion_user
      }

  provisioner "remote-exec" {
    inline = [
      "export REDIS_PASSWORD='${var.redis_password}'",
      "sudo -E /opt/install/scripts/install-redis.sh"
    ]
  }
}

# Install Node.js
resource "null_resource" "install_nodejs" {
  depends_on = [
    null_resource.install_postgresql,
    null_resource.install_redis
  ]

  connection {
    type        = "ssh"
    host        = var.ssh_host
    user        = var.ssh_user
    agent       = true
    timeout     = "10m"

    bastion_host        = var.bastion_host
    bastion_user        = var.bastion_user
      }

  provisioner "remote-exec" {
    inline = [
      "export APP_DIR='${var.app_dir}'",
      "export NODE_VERSION='${var.node_version}'",
      "sudo -E /opt/install/scripts/install-nodejs.sh"
    ]
  }
}

# Install Nginx
resource "null_resource" "install_nginx" {
  depends_on = [null_resource.install_nodejs]

  connection {
    type        = "ssh"
    host        = var.ssh_host
    user        = var.ssh_user
    agent       = true
    timeout     = "10m"

    bastion_host        = var.bastion_host
    bastion_user        = var.bastion_user
      }

  provisioner "remote-exec" {
    inline = [
      "export DOMAIN='${var.domain}'",
      "export API_PORT='${var.api_port}'",
      "sudo -E /opt/install/scripts/install-nginx.sh"
    ]
  }
}

# Deploy application
resource "null_resource" "deploy_app" {
  depends_on = [null_resource.install_nginx]

  connection {
    type        = "ssh"
    host        = var.ssh_host
    user        = var.ssh_user
    agent       = true
    timeout     = "15m"

    bastion_host        = var.bastion_host
    bastion_user        = var.bastion_user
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
      "export APP_GIT_REPO='${var.app_git_repo}'",
      "sudo -E /opt/install/scripts/deploy-app.sh"
    ]
  }
}
