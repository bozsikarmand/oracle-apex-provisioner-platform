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
  # Prefer base64-encoded key (avoids shell corruption), fall back to raw key
  git_deploy_key_content = var.git_deploy_key_base64 != "" ? base64decode(var.git_deploy_key_base64) : var.git_deploy_key
  has_deploy_key         = local.git_deploy_key_content != ""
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

# Upload deploy key if provided
resource "null_resource" "upload_deploy_key" {
  count      = local.has_deploy_key ? 1 : 0
  depends_on = [null_resource.install_nginx]

  # Re-run when key changes
  triggers = {
    key_hash = sha256(local.git_deploy_key_content)
  }

  connection {
    type    = "ssh"
    host    = var.ssh_host
    user    = var.ssh_user
    agent   = true
    timeout = "5m"

    bastion_host = var.bastion_host
    bastion_user = var.bastion_user
  }

  provisioner "remote-exec" {
    inline = [
      "sudo mkdir -p /root/.ssh",
      "sudo chmod 700 /root/.ssh"
    ]
  }

  provisioner "file" {
    content     = local.git_deploy_key_content
    destination = "/tmp/deploy_key"
  }

  provisioner "remote-exec" {
    inline = [
      "sudo mv /tmp/deploy_key /root/.ssh/deploy_key",
      "sudo chmod 600 /root/.ssh/deploy_key",
      "echo -e 'Host github.com\\n    HostName github.com\\n    User git\\n    IdentityFile /root/.ssh/deploy_key\\n    StrictHostKeyChecking no\\n\\nHost gitlab.com\\n    HostName gitlab.com\\n    User git\\n    IdentityFile /root/.ssh/deploy_key\\n    StrictHostKeyChecking no' | sudo tee /root/.ssh/config > /dev/null",
      "sudo chmod 600 /root/.ssh/config"
    ]
  }
}

# Deploy application
resource "null_resource" "deploy_app" {
  depends_on = [
    null_resource.install_nginx,
    null_resource.upload_deploy_key
  ]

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
      "export INFISICAL_SITE_URL='${var.infisical_site_url}'",
      "export INFISICAL_CLIENT_ID='${var.infisical_client_id}'",
      "export INFISICAL_CLIENT_SECRET='${var.infisical_client_secret}'",
      "export PROXMOX_ENDPOINT='${var.proxmox_endpoint}'",
      "export PROXMOX_API_TOKEN='${var.proxmox_api_token}'",
      "export PROXMOX_SSH_USER='${var.proxmox_ssh_user}'",
      "export CLOUDFLARE_TUNNEL_TOKEN='${var.cloudflare_tunnel_token}'",
      "sudo -E /opt/install/scripts/deploy-app.sh"
    ]
  }
}

# Install and configure Cloudflare tunnel
resource "null_resource" "install_cloudflared" {
  count      = var.cloudflare_tunnel_token != "" ? 1 : 0
  depends_on = [null_resource.deploy_app]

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
      "echo 'Installing Cloudflare Tunnel...'",
      "curl -L --output /tmp/cloudflared.rpm https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-x86_64.rpm",
      "sudo rpm -i /tmp/cloudflared.rpm || true",
      "sudo mkdir -p /etc/cloudflared",
      "sudo cloudflared service install '${var.cloudflare_tunnel_token}'",
      "sudo systemctl enable --now cloudflared",
      "echo 'Cloudflare Tunnel installed and running'"
    ]
  }
}
