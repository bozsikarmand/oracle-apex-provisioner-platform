# Proxmox LXC Container Module
# Creates an LXC container for the APEX Provisioner Platform

terraform {
  required_providers {
    proxmox = {
      source  = "bpg/proxmox"
      version = ">= 0.50.0"
    }
  }
}

resource "proxmox_virtual_environment_container" "ct" {
  node_name   = var.proxmox_node
  vm_id       = var.ct_id
  description = var.description

  # Container settings
  unprivileged = true
  start_on_boot = var.start_on_boot

  # OS Template
  operating_system {
    template_file_id = var.template_file_id
    type             = "ubuntu"
  }

  # CPU
  cpu {
    cores = var.cpu_cores
  }

  # Memory
  memory {
    dedicated = var.memory_mb
    swap      = var.swap_mb
  }

  # Root disk
  disk {
    datastore_id = var.storage
    size         = var.disk_size_gb
  }

  # Network
  network_interface {
    name     = "eth0"
    bridge   = var.network_bridge
    firewall = var.firewall_enabled
  }

  # Static IP configuration
  initialization {
    hostname = var.hostname

    ip_config {
      ipv4 {
        address = var.ip_address
        gateway = var.gateway
      }
    }

    dns {
      servers = var.dns_servers
    }

    user_account {
      keys     = var.ssh_public_keys
      password = var.root_password
    }
  }

  # Features for nested functionality if needed
  features {
    nesting = var.nesting_enabled
  }

  lifecycle {
    ignore_changes = [
      initialization[0].user_account[0].password,
    ]
  }
}

# Wait for container to be ready
resource "null_resource" "wait_for_ct" {
  depends_on = [proxmox_virtual_environment_container.ct]

  provisioner "local-exec" {
    command = "sleep 10"
  }
}
