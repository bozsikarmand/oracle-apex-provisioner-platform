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
  triggers = {
    vm_id = var.vm_id
  }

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

  triggers = {
    vm_id = var.vm_id
  }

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

  triggers = {
    vm_id = var.vm_id
  }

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
      "sudo DB_PASSWORD='${var.db_password}' DB_PASSWORD_FILE='${var.db_password_file}' DB_NAME='${var.db_name}' DB_USER='${var.db_user}' /opt/install/scripts/install-postgresql.sh"
    ]
  }
}

# Install Redis
resource "null_resource" "install_redis" {
  depends_on = [null_resource.upload_scripts]

  triggers = {
    vm_id = var.vm_id
  }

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
      "sudo REDIS_PASSWORD='${var.redis_password}' REDIS_PASSWORD_FILE='${var.redis_password_file}' /opt/install/scripts/install-redis.sh"
    ]
  }
}

# Install Node.js
resource "null_resource" "install_nodejs" {
  depends_on = [
    null_resource.install_postgresql,
    null_resource.install_redis
  ]

  triggers = {
    vm_id = var.vm_id
  }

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
      "sudo APP_DIR='${var.app_dir}' NODE_VERSION='${var.node_version}' /opt/install/scripts/install-nodejs.sh"
    ]
  }
}

# Install Nginx
resource "null_resource" "install_nginx" {
  depends_on = [null_resource.install_nodejs]

  triggers = {
    vm_id = var.vm_id
  }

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
      "sudo DOMAIN='${var.domain}' API_PORT='${var.api_port}' /opt/install/scripts/install-nginx.sh"
    ]
  }
}

# Upload deploy key if provided
resource "null_resource" "upload_deploy_key" {
  count      = local.has_deploy_key ? 1 : 0
  depends_on = [null_resource.install_nginx]

  # Re-run when VM recreated or key changes
  triggers = {
    vm_id    = var.vm_id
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
      "if [[ -s '${var.git_deploy_key_file}' ]]; then sudo cp '${var.git_deploy_key_file}' /tmp/deploy_key; fi",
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

  triggers = {
    vm_id = var.vm_id
  }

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
      <<-EOT
      sudo \
        APP_DIR='${var.app_dir}' \
        DB_PASSWORD='${var.db_password}' \
        DB_PASSWORD_FILE='${var.db_password_file}' \
        DB_NAME='${var.db_name}' \
        DB_USER='${var.db_user}' \
        REDIS_PASSWORD='${var.redis_password}' \
        REDIS_PASSWORD_FILE='${var.redis_password_file}' \
        JWT_SECRET='${var.jwt_secret}' \
        JWT_SECRET_FILE='${var.jwt_secret_file}' \
        API_PORT='${var.api_port}' \
        TERRAFORM_REPO_PATH='${var.terraform_repo_path}' \
        APP_GIT_REPO='${var.app_git_repo}' \
        INFISICAL_SITE_URL='${var.infisical_site_url}' \
        INFISICAL_CLIENT_ID='${var.infisical_client_id}' \
        INFISICAL_CLIENT_SECRET='${var.infisical_client_secret}' \
        PROXMOX_ENDPOINT='${var.proxmox_endpoint}' \
        PROXMOX_API_TOKEN='${var.proxmox_api_token}' \
        PROXMOX_SSH_USER='${var.proxmox_ssh_user}' \
        CLOUDFLARE_TUNNEL_TOKEN='${var.cloudflare_tunnel_token}' \
        /opt/install/scripts/deploy-app.sh
      EOT
    ]
  }
}

# Install and configure Cloudflare tunnel
resource "null_resource" "install_cloudflared" {
  count      = var.cloudflare_tunnel_token != "" ? 1 : 0
  depends_on = [null_resource.deploy_app]

  triggers = {
    vm_id = var.vm_id
  }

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
