#!/bin/bash
set -euo pipefail

# =============================================================================
# Apex Provisioner Platform - Deploy Script
# =============================================================================
# Loads secrets from SOPS/age-encrypted bootstrap.enc.yaml and runs OpenTofu.
# Replaces the BWS-based deploy.sh from homelab-core.
#
# Prerequisites:
#   - Run ./init.sh first to create bootstrap.enc.yaml
#   - age key at ~/.config/sops/age/keys.txt
#   - sops, tofu/terraform, jq installed
#
# Usage:
#   ./deploy.sh plan              # Plan core infrastructure changes
#   ./deploy.sh apply             # Apply core infrastructure changes
#   ./deploy.sh destroy           # Destroy core infrastructure
#   ./deploy.sh bootstrap         # Full first-time setup
#   ./deploy.sh apex plan         # Plan Oracle APEX stack
#   ./deploy.sh apex apply        # Apply Oracle APEX stack
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BOOTSTRAP_ENC="${SCRIPT_DIR}/bootstrap.enc.yaml"
CORE_DIR="${SCRIPT_DIR}/../core/terraform/environments/prod"
APEX_DIR="${SCRIPT_DIR}/../services/oracle-apex/dedicated/terraform/environments/prod"

# =============================================================================
# Helpers
# =============================================================================

info()  { echo -e "\033[0;36m[INFO]\033[0m $*"; }
ok()    { echo -e "\033[0;32m[OK]\033[0m $*"; }
warn()  { echo -e "\033[1;33m[WARN]\033[0m $*"; }
error() { echo -e "\033[0;31m[ERROR]\033[0m $*" >&2; }

# Get a value from decrypted bootstrap YAML
boot_get() {
  echo "$BOOTSTRAP_SECRETS" | jq -r ".$1 // \"\""
}

# =============================================================================
# Load secrets from SOPS
# =============================================================================

load_secrets() {
  if [[ ! -f "$BOOTSTRAP_ENC" ]]; then
    error "bootstrap.enc.yaml not found. Run ./init.sh first."
    exit 1
  fi

  info "Decrypting bootstrap secrets..."
  BOOTSTRAP_SECRETS=$(sops --decrypt --output-type json "$BOOTSTRAP_ENC")
  ok "Secrets loaded"
}

export_core_vars() {
  export TF_VAR_proxmox_api_token="$(boot_get proxmox_api_token)"
  export TF_VAR_openbao_admin_password="$(boot_get openbao_admin_password)"

  local role_id secret_id
  role_id=$(boot_get openbao_approle_role_id)
  secret_id=$(boot_get openbao_approle_secret_id)

  if [[ -n "$role_id" && -n "$secret_id" ]]; then
    export TF_VAR_openbao_approle_role_id="$role_id"
    export TF_VAR_openbao_approle_secret_id="$secret_id"
    info "AppRole credentials loaded"
    return 0
  else
    return 1
  fi
}

export_cloudflare_vars() {
  local cf_token
  cf_token=$(boot_get cloudflare_tunnel_token)

  if [[ -n "$cf_token" ]]; then
    export TF_VAR_cloudflare_tunnel_token="$cf_token"
    local cf_cert cf_key
    cf_cert=$(boot_get cloudflare_origin_cert)
    cf_key=$(boot_get cloudflare_origin_key)
    [[ -n "$cf_cert" ]] && export TF_VAR_cloudflare_origin_cert="$cf_cert"
    [[ -n "$cf_key" ]] && export TF_VAR_cloudflare_origin_key="$cf_key"
    info "Cloudflare secrets loaded"
  else
    warn "No Cloudflare tunnel token configured"
  fi
}

export_apex_vars() {
  local role_id secret_id
  role_id=$(boot_get openbao_approle_role_id)
  secret_id=$(boot_get openbao_approle_secret_id)

  if [[ -z "$role_id" || -z "$secret_id" ]]; then
    error "AppRole credentials not found. Run bootstrap first."
    exit 1
  fi

  # Oracle APEX uses different TF_VAR names
  export TF_VAR_openbao_role_id="$role_id"
  export TF_VAR_openbao_secret_id="$secret_id"
  info "APEX AppRole credentials loaded"
}

set_first_run_mode() {
  info "First run mode: only OpenBao VM will be deployed"
  export VAULT_TOKEN="not-configured"
  export TF_VAR_openbao_approle_role_id=""
  export TF_VAR_openbao_approle_secret_id=""
}

# =============================================================================
# SSH Tunnel management
# =============================================================================

start_ssh_tunnel() {
  local openbao_ip="${1:-}"
  local ssh_jump_host ssh_bastion_user ssh_bastion_key

  # Strip CIDR notation
  openbao_ip="${openbao_ip%/*}"

  ssh_jump_host=$(echo "$(boot_get proxmox_endpoint)" | sed 's|https\?://||;s|:.*||')
  ssh_bastion_user=$(boot_get proxmox_ssh_user)
  ssh_bastion_key="${SCRIPT_DIR}/.keys/terraform-deploy"

  # Use bastion key from home if bootstrap key doesn't exist yet
  if [[ ! -f "$ssh_bastion_key" ]]; then
    ssh_bastion_key="$HOME/.ssh/homeserver"
  fi

  if ss -tln 2>/dev/null | grep -q ':8200 '; then
    info "SSH tunnel to OpenBao already active"
    return 0
  fi

  info "Starting SSH tunnel to OpenBao (localhost:8200 -> ${openbao_ip}:8200)..."
  ssh -i "$ssh_bastion_key" \
    -L "8200:${openbao_ip}:8200" \
    "${ssh_bastion_user}@${ssh_jump_host}" \
    -N -f -o StrictHostKeyChecking=no -o ExitOnForwardFailure=yes

  for _ in $(seq 1 10); do
    if ss -tln 2>/dev/null | grep -q ':8200 '; then
      ok "SSH tunnel established"
      return 0
    fi
    sleep 0.5
  done
  warn "SSH tunnel may not be ready yet"
}

stop_ssh_tunnel() {
  local openbao_ip
  openbao_ip=$(boot_get openbao_ip 2>/dev/null || echo "192.168.100.20")
  openbao_ip="${openbao_ip%/*}"

  local pids
  pids=$(pgrep -f "ssh.*-L.*8200:${openbao_ip}:8200" || true)
  if [[ -n "$pids" ]]; then
    info "Stopping SSH tunnel (PID: $pids)..."
    kill $pids 2>/dev/null || true
  fi
}

trap stop_ssh_tunnel EXIT

# =============================================================================
# Store AppRole creds back into bootstrap.enc.yaml
# =============================================================================

store_approle_creds() {
  local role_id="$1" secret_id="$2"

  info "Storing AppRole credentials in bootstrap.enc.yaml..."

  # Decrypt, update, re-encrypt
  local tmp_yaml
  tmp_yaml=$(mktemp)
  sops --decrypt --output-type json "$BOOTSTRAP_ENC" | \
    jq ".openbao_approle_role_id = \"$role_id\" | .openbao_approle_secret_id = \"$secret_id\"" \
    > "$tmp_yaml"

  cd "$SCRIPT_DIR"
  sops --encrypt --input-type json --output-type yaml "$tmp_yaml" > "$BOOTSTRAP_ENC"
  rm -f "$tmp_yaml"

  # Reload secrets
  BOOTSTRAP_SECRETS=$(sops --decrypt --output-type json "$BOOTSTRAP_ENC")
  ok "AppRole credentials stored"
}

# =============================================================================
# Bootstrap: Full first-time setup
# =============================================================================

run_bootstrap() {
  echo "============================================================"
  echo "  APEX PROVISIONER PLATFORM - BOOTSTRAP"
  echo "============================================================"
  echo ""
  echo "This will:"
  echo "  1. Deploy OpenBao + Proxy VMs"
  echo "  2. Read AppRole credentials from OpenBao"
  echo "  3. Store credentials in bootstrap.enc.yaml"
  echo "  4. Start SSH tunnel to OpenBao"
  echo "  5. Generate secrets + configure Proxy VM"
  echo ""

  read -rp "Continue? [y/N] " confirm
  if [[ "$confirm" != "y" && "$confirm" != "Y" ]]; then
    echo "Aborted."
    exit 0
  fi

  local openbao_ip ssh_jump_host ssh_bastion_user deploy_user ssh_deploy_key
  openbao_ip=$(boot_get openbao_ip)
  openbao_ip="${openbao_ip%/*}"  # Strip CIDR
  ssh_jump_host=$(echo "$(boot_get proxmox_endpoint)" | sed 's|https\?://||;s|:.*||')
  ssh_bastion_user=$(boot_get proxmox_ssh_user)
  deploy_user="deploy"
  ssh_deploy_key="${SCRIPT_DIR}/.keys/terraform-deploy"

  # Use home key if bootstrap key doesn't exist
  local ssh_bastion_key="$ssh_deploy_key"
  if [[ ! -f "$ssh_bastion_key" ]]; then
    ssh_bastion_key="$HOME/.ssh/homeserver"
  fi

  # --- Step 1: Deploy OpenBao + Proxy VMs (first run - no secrets) ---
  echo ""
  echo ">>> Step 1/5: Deploying OpenBao + Proxy VMs..."
  export TF_VAR_proxmox_api_token="$(boot_get proxmox_api_token)"
  export TF_VAR_openbao_admin_password="$(boot_get openbao_admin_password)"
  export_cloudflare_vars
  set_first_run_mode

  cd "$CORE_DIR"
  tofu init -upgrade
  tofu apply -auto-approve

  # --- Step 2: Read AppRole credentials ---
  echo ""
  echo ">>> Step 2/5: Reading AppRole credentials from OpenBao VM..."
  local actual_ip
  actual_ip=$(tofu output -raw openbao_vm_ip)
  info "Waiting for OpenBao VM ($actual_ip) to be ready..."

  local ssh_proxy_cmd="ssh -i $ssh_bastion_key -W %h:%p ${ssh_bastion_user}@${ssh_jump_host}"

  for i in $(seq 1 60); do
    if ssh -i "$ssh_deploy_key" \
         -o StrictHostKeyChecking=no \
         -o ConnectTimeout=5 \
         -o ProxyCommand="$ssh_proxy_cmd" \
         "${deploy_user}@${actual_ip}" \
         'test -f ~/.openbao/approle-credentials.json' 2>/dev/null; then
      ok "OpenBao VM is ready"
      break
    fi
    if [[ "$i" -eq 60 ]]; then
      error "Timed out waiting for AppRole credentials (10 min)"
      exit 1
    fi
    echo "  Attempt $i/60 - waiting 10s..."
    sleep 10
  done

  local approle_json role_id secret_id_val
  approle_json=$(ssh -i "$ssh_deploy_key" \
    -o StrictHostKeyChecking=no \
    -o ProxyCommand="$ssh_proxy_cmd" \
    "${deploy_user}@${actual_ip}" \
    'cat ~/.openbao/approle-credentials.json')

  role_id=$(echo "$approle_json" | jq -r '.role_id')
  secret_id_val=$(echo "$approle_json" | jq -r '.secret_id')

  if [[ -z "$role_id" || "$role_id" == "null" ]]; then
    error "Failed to read AppRole credentials from OpenBao VM"
    exit 1
  fi
  info "AppRole Role ID: ${role_id:0:8}..."

  # --- Step 3: Store in bootstrap.enc.yaml ---
  echo ""
  echo ">>> Step 3/5: Storing AppRole credentials..."
  store_approle_creds "$role_id" "$secret_id_val"

  # --- Step 4: SSH Tunnel ---
  echo ""
  echo ">>> Step 4/5: Starting SSH tunnel to OpenBao..."
  start_ssh_tunnel "$actual_ip"

  # --- Step 5: Re-apply with real credentials ---
  echo ""
  echo ">>> Step 5/5: Generating secrets + configuring infrastructure..."
  unset VAULT_TOKEN
  export TF_VAR_openbao_approle_role_id="$role_id"
  export TF_VAR_openbao_approle_secret_id="$secret_id_val"

  cd "$CORE_DIR"
  tofu apply -auto-approve

  # --- Done ---
  echo ""
  echo "============================================================"
  echo "  BOOTSTRAP COMPLETE"
  echo "============================================================"
  echo ""
  echo "Core infrastructure deployed:"
  echo "  OpenBao: https://localhost:8200/ui (via SSH tunnel)"
  echo "  Proxy:   $(boot_get proxy_ip)"
  echo ""
  echo "To deploy Oracle APEX stack:"
  echo "  ./deploy.sh apex apply"
  echo ""
  echo "For future changes:"
  echo "  ./deploy.sh plan"
  echo "  ./deploy.sh apply"
  echo "============================================================"
}

# =============================================================================
# Run tofu in a directory
# =============================================================================

run_tofu() {
  local dir="$1" action="$2"

  cd "$dir"
  tofu init -upgrade

  case "$action" in
    plan)
      info "Running: tofu plan"
      tofu plan
      ;;
    apply)
      info "Running: tofu apply"
      tofu apply
      ;;
    destroy)
      info "Running: tofu destroy"
      tofu destroy
      ;;
    *)
      error "Unknown action: $action"
      exit 1
      ;;
  esac
}

# =============================================================================
# Main
# =============================================================================

COMMAND="${1:-plan}"
SUBCOMMAND="${2:-}"

# Load secrets for all commands
load_secrets

case "$COMMAND" in
  bootstrap)
    run_bootstrap
    ;;

  apex)
    # Deploy Oracle APEX stack
    if [[ -z "$SUBCOMMAND" ]]; then
      error "Usage: $0 apex {plan|apply|destroy}"
      exit 1
    fi
    if [[ ! -d "$APEX_DIR" ]]; then
      error "Oracle APEX directory not found: $APEX_DIR"
      exit 1
    fi
    export_apex_vars
    start_ssh_tunnel "$(boot_get openbao_ip)"
    run_tofu "$APEX_DIR" "$SUBCOMMAND"
    ;;

  plan|apply|destroy)
    # Core infrastructure
    export_core_vars && start_ssh_tunnel "$(boot_get openbao_ip)" || set_first_run_mode
    export_cloudflare_vars
    run_tofu "$CORE_DIR" "$COMMAND"
    ;;

  *)
    echo "Usage: $0 {plan|apply|destroy|bootstrap|apex plan|apex apply|apex destroy}"
    exit 1
    ;;
esac
