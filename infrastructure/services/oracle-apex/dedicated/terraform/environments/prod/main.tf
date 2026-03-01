################################################################################
# Oracle APEX Production Environment - 2-VM Architecture
#
# Architecture:
#   - Database VM: Oracle 26ai + APEX
#   - Web VM: Tomcat 9 + ORDS
#   - Proxy: Uses shared homelab-core proxy VM
#
# Network:
#   - Private network (vmbr1) between VMs
#   - Routing config added to shared proxy
#   - Admin access via SSH tunnel only
################################################################################

terraform {
  required_version = ">= 1.6.0"

  required_providers {
    proxmox = {
      source  = "bpg/proxmox"
      version = ">= 0.70.0"
    }
    null = {
      source  = "hashicorp/null"
      version = ">= 3.0"
    }
    local = {
      source  = "hashicorp/local"
      version = ">= 2.0"
    }
    vault = {
      source  = "hashicorp/vault"
      version = ">= 4.0.0"
    }
  }
}

# =============================================================================
# Variables for OpenBao (from TF_VAR environment variables)
# =============================================================================

variable "openbao_address" {
  description = "OpenBao API address (via SSH tunnel: https://localhost:8200)"
  type        = string
  default     = "https://localhost:8200"
}

variable "openbao_role_id" {
  description = "OpenBao AppRole Role ID"
  type        = string
  sensitive   = true
}

variable "openbao_secret_id" {
  description = "OpenBao AppRole Secret ID"
  type        = string
  sensitive   = true
}

# =============================================================================
# OpenBao (Vault) Provider - Secrets Management
# =============================================================================
# Requires SSH tunnel: ssh -L 8200:192.168.100.20:8200 root@192.168.1.156 -N

provider "vault" {
  address          = var.openbao_address
  skip_tls_verify  = true
  skip_child_token = true

  auth_login {
    path = "auth/approle/login"
    parameters = {
      role_id   = var.openbao_role_id
      secret_id = var.openbao_secret_id
    }
  }
}

data "vault_kv_secret_v2" "oracle_apex" {
  mount = "secret"
  name  = "oracle-apex-prod"
}

################################################################################
# Provider Configuration
################################################################################

provider "proxmox" {
  endpoint  = var.proxmox_endpoint
  api_token = data.vault_kv_secret_v2.oracle_apex.data["infra-proxmox-api-token"]
  insecure  = var.proxmox_insecure

  ssh {
    agent       = true
    username    = var.proxmox_ssh_user
    private_key = file(pathexpand(var.ssh_private_key_path))
  }
}

################################################################################
# Local Variables - Network Configuration
################################################################################

locals {
  # Private network IP addresses
  db_private_ip    = cidrhost(var.private_network_subnet, 30)  # 192.168.100.30
  web_private_ip   = cidrhost(var.private_network_subnet, 21)  # 192.168.100.21 (20 is OpenBao)
  proxy_private_ip = cidrhost(var.private_network_subnet, 10)  # 192.168.100.10 (homelab-core)

  # Common SSH key
  ssh_public_key = file(pathexpand(var.ssh_public_key_path))

  # Extract just the IP from the endpoint
  proxmox_ip = element(split(":", replace(var.proxmox_endpoint, "https://", "")), 0)

  # =============================================================================
  # Secrets from OpenBao (secret/oracle-apex-prod)
  # =============================================================================
  # db - Database
  oracle_sys_password            = data.vault_kv_secret_v2.oracle_apex.data["db-sys-password"]
  # apex - APEX platform
  apex_admin_password            = data.vault_kv_secret_v2.oracle_apex.data["apex-admin-password"]
  apex_admin_email               = try(data.vault_kv_secret_v2.oracle_apex.data["apex-admin-email"], "admin@localhost")
  apex_public_user_password      = data.vault_kv_secret_v2.oracle_apex.data["apex-public-user-password"]
  apex_listener_password         = data.vault_kv_secret_v2.oracle_apex.data["apex-listener-password"]
  apex_rest_public_user_password = data.vault_kv_secret_v2.oracle_apex.data["apex-rest-public-user-password"]
  # ords - ORDS middleware
  ords_public_user_password      = data.vault_kv_secret_v2.oracle_apex.data["ords-public-user-password"]
  # ws - Workspace / application
  oracle_workspace_name          = try(data.vault_kv_secret_v2.oracle_apex.data["ws-name"], "")
  oracle_workspace_password      = try(data.vault_kv_secret_v2.oracle_apex.data["ws-password"], "")
  oracle_dev_username            = try(data.vault_kv_secret_v2.oracle_apex.data["ws-dev-username"], "")
  oracle_dev_password            = try(data.vault_kv_secret_v2.oracle_apex.data["ws-dev-password"], "")
  oracle_dev_email               = try(data.vault_kv_secret_v2.oracle_apex.data["ws-dev-email"], "")
  oracle_lib_password            = try(data.vault_kv_secret_v2.oracle_apex.data["ws-lib-password"], "")
  oracle_lib_log_password        = try(data.vault_kv_secret_v2.oracle_apex.data["ws-lib-log-password"], "")
  portfolio_schema_password      = try(data.vault_kv_secret_v2.oracle_apex.data["ws-portfolio-password"], "")

  # Generate Traefik routing config for APEX
  # Public: portfolio landing page only (JSP)
  # ORDS/APEX/API: blocked from public, accessible via SSH tunnel to Web VM
  apex_routing_config = <<-EOT
  # APEX/ORDS Routing Configuration
  # Generated by oracle-apex-prod Terraform
  # Public: landing page only
  # ORDS/APEX/API: blocked, accessible only via SSH tunnel to ${local.web_private_ip}:8080
  http:
    routers:
      # Block ALL ORDS/APEX/API access from public
      block-ords-public:
        rule: "Host(`${var.domain}`) && (PathPrefix(`/ords`) || PathPrefix(`/i`) || PathPrefix(`/api`) || PathPrefix(`/admin`))"
        entryPoints:
          - websecure
        service: apex-web
        middlewares:
          - apex-block-access
          - apex-security-headers
        tls: {}
        priority: 20

      # Landing page (Tomcat ROOT webapp serves index.jsp)
      landing-page:
        rule: "Host(`${var.domain}`)"
        entryPoints:
          - websecure
        service: apex-web
        middlewares:
          - apex-security-headers
          - apex-rate-limit
        tls: {}
        priority: 10

    services:
      apex-web:
        loadBalancer:
          servers:
            - url: "http://${local.web_private_ip}:8080"
          healthCheck:
            path: /
            interval: 30s
            timeout: 5s

    middlewares:
      # Block access - redirect to blocked.html
      apex-block-access:
        replacePath:
          path: "/blocked.html"

      apex-security-headers:
        headers:
          browserXssFilter: true
          contentTypeNosniff: true
          forceSTSHeader: true
          stsIncludeSubdomains: true
          stsPreload: true
          stsSeconds: 31536000
          customFrameOptionsValue: "SAMEORIGIN"
          customResponseHeaders:
            X-Robots-Tag: "noindex,nofollow,nosnippet,noarchive,notranslate,noimageindex"

      apex-rate-limit:
        rateLimit:
          average: 100
          burst: 50
          period: 1s
  EOT
}

################################################################################
# SHARED MODULES FROM HOMELAB-CORE
################################################################################

module "proxmox_vm_db" {
  source = "../../../../../../core/terraform/modules/proxmox-vm"

  vm_name     = "${var.vm_name_prefix}-db"
  vm_id       = var.vm_id_db
  target_node = var.proxmox_node
  description = "Oracle Database ${var.oracle_version} + APEX ${var.apex_version}"
  tags        = ["oracle", "apex", "database", "production"]

  # OS
  os_type    = var.os_type
  os_version = var.os_version

  # Hardware - Database needs more resources
  cpu_cores = var.db_cpu_cores
  memory_mb = var.db_memory_mb
  hugepages = ""

  # Storage
  storage_pool      = var.storage_pool
  disk_size         = var.db_disk_size
  data_disk_enabled = true
  data_disk_size    = var.db_data_disk_size

  # Private network only
  network_bridge = var.private_network_bridge
  ip_address     = "${local.db_private_ip}/24"
  gateway        = var.private_network_gateway
  dns_servers    = var.dns_servers

  # Cloud-init
  cloud_init_user       = var.ssh_user
  cloud_init_ssh_keys   = [local.ssh_public_key]
  cloud_init_user_data  = module.cloud_init_db.user_data
  cloud_init_datastore  = var.cloud_init_datastore
  cloud_image_datastore = var.cloud_image_datastore

  # SSH jump host for private network
  ssh_jump_host        = local.proxmox_ip
  ssh_bastion_user     = var.proxmox_ssh_user
  ssh_private_key_path = var.ssh_private_key_path

  # Database starts first
  startup_order = 1
  startup_delay = 0
}

module "proxmox_vm_web" {
  source = "../../../../../../core/terraform/modules/proxmox-vm"

  vm_name     = "${var.vm_name_prefix}-web"
  vm_id       = var.vm_id_web
  target_node = var.proxmox_node
  description = "ORDS ${var.ords_version} + Tomcat ${var.tomcat_version}"
  tags        = ["ords", "tomcat", "web", "production"]

  # OS
  os_type    = var.os_type
  os_version = var.os_version

  # Hardware
  cpu_cores = var.web_cpu_cores
  memory_mb = var.web_memory_mb
  hugepages = ""

  # Storage
  storage_pool = var.storage_pool
  disk_size    = var.web_disk_size

  # Private network only
  network_bridge = var.private_network_bridge
  ip_address     = "${local.web_private_ip}/24"
  gateway        = var.private_network_gateway
  dns_servers    = var.dns_servers

  # Cloud-init
  cloud_init_user       = var.ssh_user
  cloud_init_ssh_keys   = [local.ssh_public_key]
  cloud_init_user_data  = module.cloud_init_web.user_data
  cloud_init_datastore  = var.cloud_init_datastore
  cloud_image_datastore = var.cloud_image_datastore

  # SSH jump host for private network
  ssh_jump_host        = local.proxmox_ip
  ssh_bastion_user     = var.proxmox_ssh_user
  ssh_private_key_path = var.ssh_private_key_path

  # Web starts after database
  startup_order = 2
  startup_delay = 30
}

################################################################################
# LOCAL MODULES
################################################################################

module "cloud_init_db" {
  source = "../../modules/cloud-init-db"

  hostname            = "${var.vm_name_prefix}-db"
  timezone            = var.timezone
  username            = var.ssh_user
  ssh_authorized_keys = [local.ssh_public_key]
  password_hash       = var.deploy_password_hash
  os_type             = var.os_type

  vm_ip        = local.db_private_ip
  vm_memory_mb = var.db_memory_mb
  web_vm_ip    = local.web_private_ip

  admin_ssh_source_ip = var.private_network_gateway
}

module "cloud_init_web" {
  source = "../../modules/cloud-init-web"

  hostname            = "${var.vm_name_prefix}-web"
  timezone            = var.timezone
  username            = var.ssh_user
  ssh_authorized_keys = [local.ssh_public_key]
  password_hash       = var.deploy_password_hash
  os_type             = var.os_type

  proxy_vm_ip = local.proxy_private_ip
  db_vm_ip    = local.db_private_ip
  gateway_ip  = var.private_network_gateway
}

module "provisioner_db" {
  source     = "../../modules/provisioner-db"
  depends_on = [module.proxmox_vm_db]

  ssh_host             = local.db_private_ip
  ssh_user             = var.ssh_user
  ssh_private_key_path = var.ssh_private_key_path

  bastion_host             = local.proxmox_ip
  bastion_user             = var.proxmox_ssh_user
  bastion_private_key_path = var.ssh_private_key_path

  oracle_version      = var.oracle_version
  oracle_edition      = var.oracle_edition
  oracle_sid          = var.oracle_sid
  oracle_pdb          = var.oracle_pdb
  oracle_charset      = var.oracle_charset
  oracle_sys_password = local.oracle_sys_password

  apex_version                    = var.apex_version
  apex_admin_email                = local.apex_admin_email
  apex_admin_password             = local.apex_admin_password
  apex_public_user_password       = local.apex_public_user_password
  apex_listener_password          = local.apex_listener_password
  apex_rest_public_user_password  = local.apex_rest_public_user_password

  workspace_name     = local.oracle_workspace_name
  workspace_password = local.oracle_workspace_password
  dev_username       = local.oracle_dev_username
  dev_password       = local.oracle_dev_password
  dev_email          = local.oracle_dev_email

  lib_password              = local.oracle_lib_password
  lib_log_password          = local.oracle_lib_log_password
  portfolio_schema_password = local.portfolio_schema_password

  bind_address = local.db_private_ip
  web_vm_ip    = local.web_private_ip
}

module "provisioner_web" {
  source     = "../../modules/provisioner-web"
  depends_on = [module.proxmox_vm_web, module.provisioner_db]

  ssh_host             = local.web_private_ip
  ssh_user             = var.ssh_user
  ssh_private_key_path = var.ssh_private_key_path

  bastion_host             = local.proxmox_ip
  bastion_user             = var.proxmox_ssh_user
  bastion_private_key_path = var.ssh_private_key_path

  tomcat_version = var.tomcat_version
  tomcat_port    = 8080
  ords_version   = var.ords_version
  apex_version   = var.apex_version

  db_vm_ip                  = local.db_private_ip
  oracle_pdb                = var.oracle_pdb
  oracle_sys_password       = local.oracle_sys_password
  ords_public_user_password = local.ords_public_user_password

  bind_address        = local.web_private_ip
  enable_landing_page = var.enable_landing_page
}

################################################################################
# POST-ORDS: Configure Portfolio REST endpoints on DB VM
################################################################################
# Runs AFTER ORDS is installed (provisioner_web), because ORDS creates
# ORDS_PUBLIC_USER and ORDS PL/SQL packages in the database.

resource "null_resource" "configure_portfolio_ords" {
  depends_on = [module.provisioner_web, module.provisioner_db]

  count = local.portfolio_schema_password != "" ? 1 : 0

  connection {
    type        = "ssh"
    host        = local.db_private_ip
    user        = var.ssh_user
    private_key = file(pathexpand(var.ssh_private_key_path))
    port        = 22

    bastion_host        = local.proxmox_ip
    bastion_user        = var.proxmox_ssh_user
    bastion_private_key = file(pathexpand(var.ssh_private_key_path))
  }

  provisioner "file" {
    source      = "${path.module}/../../modules/provisioner-db/scripts/configure-portfolio-ords.sh"
    destination = "/tmp/configure-portfolio-ords.sh"
  }

  provisioner "remote-exec" {
    inline = [
      "chmod +x /tmp/configure-portfolio-ords.sh",
      "sudo /tmp/configure-portfolio-ords.sh '${var.oracle_sid}' '${var.oracle_pdb}' 'PORTFOLIO' '${local.portfolio_schema_password}'",
    ]
  }
}

################################################################################
# STORE PORTFOLIO OAUTH2 CREDENTIALS IN OPENBAO
################################################################################
# Reads credentials from temp file on DB VM and stores in OpenBao alongside
# other secrets at secret/oracle-apex-prod.

resource "null_resource" "store_portfolio_oauth_creds" {
  depends_on = [null_resource.configure_portfolio_ords]

  count = local.portfolio_schema_password != "" ? 1 : 0

  triggers = {
    ords_config = null_resource.configure_portfolio_ords[0].id
  }

  provisioner "local-exec" {
    command = <<-EOT
      set -euo pipefail

      # Check if credentials file exists on DB VM
      FILE_EXISTS=$(ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR \
        -i "${pathexpand(var.ssh_private_key_path)}" \
        -J "${var.proxmox_ssh_user}@${local.proxmox_ip}" \
        "${var.ssh_user}@${local.db_private_ip}" \
        'sudo test -f /tmp/portfolio-oauth2-creds.json && echo yes || echo no')

      if [[ "$FILE_EXISTS" != "yes" ]]; then
        echo "WARNING: /tmp/portfolio-oauth2-creds.json not found on DB VM — OAuth2 credentials not stored in OpenBao"
        echo "You can retrieve them manually: sqlplus / as sysdba → SELECT client_id, client_secret FROM user_ords_clients WHERE name = 'portfolio-admin-client';"
        exit 0
      fi

      # Read credentials from DB VM via SSH
      CREDS=$(ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR \
        -i "${pathexpand(var.ssh_private_key_path)}" \
        -J "${var.proxmox_ssh_user}@${local.proxmox_ip}" \
        "${var.ssh_user}@${local.db_private_ip}" \
        'sudo cat /tmp/portfolio-oauth2-creds.json && sudo rm -f /tmp/portfolio-oauth2-creds.json')

      CLIENT_ID=$(echo "$CREDS" | jq -r '.client_id')
      CLIENT_SECRET=$(echo "$CREDS" | jq -r '.client_secret')

      if [[ -z "$CLIENT_ID" || "$CLIENT_ID" == "null" ]]; then
        echo "ERROR: Failed to extract OAuth2 credentials from DB VM"
        exit 1
      fi

      # Authenticate to OpenBao via AppRole
      VAULT_TOKEN=$(curl -sk -X POST "${var.openbao_address}/v1/auth/approle/login" \
        -d "{\"role_id\": \"$OPENBAO_ROLE_ID\", \"secret_id\": \"$OPENBAO_SECRET_ID\"}" \
        | jq -r '.auth.client_token')

      if [[ -z "$VAULT_TOKEN" || "$VAULT_TOKEN" == "null" ]]; then
        echo "ERROR: Failed to authenticate to OpenBao"
        exit 1
      fi

      # Read existing secrets (merge to preserve other keys)
      EXISTING=$(curl -sk -H "X-Vault-Token: $VAULT_TOKEN" \
        "${var.openbao_address}/v1/secret/data/oracle-apex-prod" \
        | jq -r '.data.data // {}')

      # Merge in OAuth2 credentials
      MERGED=$(echo "$EXISTING" | jq \
        --arg cid "$CLIENT_ID" --arg csec "$CLIENT_SECRET" \
        '. + {"portfolio-oauth2-client-id": $cid, "portfolio-oauth2-client-secret": $csec}')

      # Write back to OpenBao
      curl -sk -X POST "${var.openbao_address}/v1/secret/data/oracle-apex-prod" \
        -H "X-Vault-Token: $VAULT_TOKEN" \
        -H "Content-Type: application/json" \
        -d "{\"data\": $MERGED}" > /dev/null

      echo "OAuth2 credentials stored in OpenBao at secret/oracle-apex-prod"
    EOT

    environment = {
      OPENBAO_ROLE_ID   = var.openbao_role_id
      OPENBAO_SECRET_ID = var.openbao_secret_id
    }
  }
}

################################################################################
# UPDATE PROXY ROUTING (on homelab-core proxy VM)
################################################################################

resource "null_resource" "update_proxy_routing" {
  depends_on = [module.provisioner_web, null_resource.configure_portfolio_ords]

  triggers = {
    routing_config = sha256(local.apex_routing_config)
    proxy_ip       = local.proxy_private_ip
    web_ip         = local.web_private_ip
  }

  connection {
    type        = "ssh"
    host        = local.proxy_private_ip
    user        = var.ssh_user
    private_key = file(pathexpand(var.ssh_private_key_path))
    port        = 22

    bastion_host        = local.proxmox_ip
    bastion_user        = var.proxmox_ssh_user
    bastion_private_key = file(pathexpand(var.ssh_private_key_path))
  }

  provisioner "file" {
    content     = local.apex_routing_config
    destination = "/tmp/apex-routing.yml"
  }

  provisioner "remote-exec" {
    inline = [
      "sudo mv /tmp/apex-routing.yml /etc/traefik/dynamic/apex-routing.yml",
      "sudo chown traefik:traefik /etc/traefik/dynamic/apex-routing.yml",
      "sudo rm -f /etc/traefik/dynamic/ords.yml",
      "echo 'Verifying Traefik routing config...'",
      "sudo test -f /etc/traefik/dynamic/apex-routing.yml && echo 'APEX routing config uploaded to Traefik' || (echo 'ERROR: routing config missing!' && exit 1)",
    ]
  }
}

################################################################################
# Outputs
################################################################################

output "vm_info" {
  description = "VM information"
  value = {
    database = {
      name       = module.proxmox_vm_db.vm_name
      id         = module.proxmox_vm_db.vm_id
      private_ip = local.db_private_ip
    }
    web = {
      name       = module.proxmox_vm_web.vm_name
      id         = module.proxmox_vm_web.vm_id
      private_ip = local.web_private_ip
    }
    proxy = {
      note       = "Using shared proxy from homelab-core"
      private_ip = local.proxy_private_ip
    }
  }
}

output "connection_info" {
  description = "Connection information"
  value = {
    apex_url          = "https://${var.domain}/ords/apex"
    ords_url          = "https://${var.domain}/ords/"
    internal_apex_url = "http://${local.web_private_ip}:8080/ords/apex"
    traefik_dashboard = "http://${local.proxy_private_ip}:8080/dashboard/ (via SSH tunnel)"
  }
}

output "ssh_commands" {
  description = "SSH commands for accessing VMs"
  value = {
    database       = "ssh ${var.ssh_user}@${local.db_private_ip}"
    web            = "ssh ${var.ssh_user}@${local.web_private_ip}"
    proxy          = "ssh ${var.ssh_user}@${local.proxy_private_ip}"
    traefik_tunnel = "ssh -L 8080:localhost:8080 ${var.ssh_user}@${local.proxy_private_ip}"
  }
}

output "oracle_connection" {
  description = "Oracle Database connection string"
  value       = module.provisioner_db.connection_string
}

output "network_info" {
  description = "Network configuration"
  value = {
    private_network_bridge = var.private_network_bridge
    private_network_subnet = var.private_network_subnet
    db_ip                  = local.db_private_ip
    web_ip                 = local.web_private_ip
    proxy_ip               = local.proxy_private_ip
  }
}
