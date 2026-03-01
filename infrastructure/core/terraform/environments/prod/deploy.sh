#!/bin/bash
set -euo pipefail

# =============================================================================
# Homelab Core Infrastructure Deploy Script
# =============================================================================
# Loads secrets from SOPS-encrypted bootstrap and runs OpenTofu.
#
# Prefer using the bootstrap deploy.sh instead:
#   cd infrastructure/bootstrap && ./deploy.sh plan
#
# This script can also be used standalone:
#   ./deploy.sh plan          # Plan changes
#   ./deploy.sh apply         # Apply changes
#   ./deploy.sh destroy       # Destroy infrastructure
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BOOTSTRAP_ENC="${SCRIPT_DIR}/../../../bootstrap/bootstrap.enc.yaml"

# Check for sops
if ! command -v sops &>/dev/null; then
  echo "ERROR: sops CLI not found"
  echo "Install from: https://github.com/getsops/sops/releases"
  exit 1
fi

# Check for bootstrap secrets
if [[ ! -f "$BOOTSTRAP_ENC" ]]; then
  echo "ERROR: bootstrap.enc.yaml not found at $BOOTSTRAP_ENC"
  echo "Run infrastructure/bootstrap/init.sh first"
  exit 1
fi

# =============================================================================
# Load secrets from SOPS
# =============================================================================

echo "Loading secrets from SOPS-encrypted bootstrap..."

BOOTSTRAP_SECRETS=$(sops --decrypt --output-type json "$BOOTSTRAP_ENC")

boot_get() {
  echo "$BOOTSTRAP_SECRETS" | jq -r ".$1 // \"\""
}

export TF_VAR_proxmox_api_token="$(boot_get proxmox_api_token)"
export TF_VAR_openbao_admin_password="$(boot_get openbao_admin_password)"

# =============================================================================
# Load AppRole + Cloudflare (optional)
# =============================================================================

ROLE_ID=$(boot_get openbao_approle_role_id)
SECRET_ID=$(boot_get openbao_approle_secret_id)
FIRST_RUN=false

if [[ -n "$ROLE_ID" && -n "$SECRET_ID" ]]; then
  echo "AppRole credentials loaded."
  export TF_VAR_openbao_approle_role_id="$ROLE_ID"
  export TF_VAR_openbao_approle_secret_id="$SECRET_ID"
else
  echo "First run mode: only OpenBao VM will be deployed."
  export VAULT_TOKEN="not-configured"
  export TF_VAR_openbao_approle_role_id=""
  export TF_VAR_openbao_approle_secret_id=""
  FIRST_RUN=true
fi

# Cloudflare secrets
CF_TOKEN=$(boot_get cloudflare_tunnel_token)
if [[ -n "$CF_TOKEN" ]]; then
  export TF_VAR_cloudflare_tunnel_token="$CF_TOKEN"
  CF_CERT=$(boot_get cloudflare_origin_cert)
  CF_KEY=$(boot_get cloudflare_origin_key)
  [[ -n "$CF_CERT" ]] && export TF_VAR_cloudflare_origin_cert="$CF_CERT"
  [[ -n "$CF_KEY" ]] && export TF_VAR_cloudflare_origin_key="$CF_KEY"
  echo "Cloudflare secrets loaded."
fi

# =============================================================================
# SSH Tunnel management
# =============================================================================

OPENBAO_IP=$(boot_get openbao_ip)
OPENBAO_IP="${OPENBAO_IP%/*}"  # Strip CIDR
SSH_JUMP_HOST=$(echo "$(boot_get proxmox_endpoint)" | sed 's|https\?://||;s|:.*||')
SSH_BASTION_USER=$(boot_get proxmox_ssh_user)
SSH_BASTION_KEY="${SCRIPT_DIR}/../../../bootstrap/.keys/terraform-deploy"

# Fallback to home key
if [[ ! -f "$SSH_BASTION_KEY" ]]; then
  SSH_BASTION_KEY="$HOME/.ssh/homeserver"
fi

start_ssh_tunnel() {
  if ss -tln 2>/dev/null | grep -q ':8200 '; then
    echo "SSH tunnel to OpenBao already active (port 8200 in use)."
    return 0
  fi

  echo "Starting SSH tunnel to OpenBao (localhost:8200 -> ${OPENBAO_IP}:8200)..."
  ssh -i "$SSH_BASTION_KEY" \
    -L "8200:${OPENBAO_IP}:8200" \
    "${SSH_BASTION_USER}@${SSH_JUMP_HOST}" \
    -N -f -o StrictHostKeyChecking=no -o ExitOnForwardFailure=yes

  for i in $(seq 1 10); do
    if ss -tln 2>/dev/null | grep -q ':8200 '; then
      echo "SSH tunnel established."
      return 0
    fi
    sleep 0.5
  done
  echo "WARNING: SSH tunnel may not be ready yet."
}

stop_ssh_tunnel() {
  local pids
  pids=$(pgrep -f "ssh.*-L.*8200:${OPENBAO_IP}:8200" || true)
  if [[ -n "$pids" ]]; then
    echo "Stopping SSH tunnel (PID: $pids)..."
    kill $pids 2>/dev/null || true
  fi
}

trap stop_ssh_tunnel EXIT

if [[ "$FIRST_RUN" != "true" ]]; then
  start_ssh_tunnel
fi

echo "Secrets loaded successfully."
echo ""

# =============================================================================
# Run OpenTofu
# =============================================================================

COMMAND="${1:-plan}"

tofu init -upgrade

case "$COMMAND" in
  plan)
    echo "Running: tofu plan"
    tofu plan
    ;;
  apply)
    echo "Running: tofu apply"
    tofu apply
    ;;
  destroy)
    echo "Running: tofu destroy"
    tofu destroy
    ;;
  *)
    echo "Usage: $0 {plan|apply|destroy}"
    exit 1
    ;;
esac
