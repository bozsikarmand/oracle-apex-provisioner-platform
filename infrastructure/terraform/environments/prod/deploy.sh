#!/bin/bash
set -euo pipefail

# =============================================================================
# APEX Provisioner Platform - Production Deploy Script
# =============================================================================
# Auto-discovers and loads secrets from OpenBao or Infisical
#
# Prerequisites:
#   For OpenBao:
#     - OPENBAO_ADDR environment variable set
#     - OPENBAO_ROLE_ID and OPENBAO_SECRET_ID set (or bao CLI authenticated)
#   For Infisical:
#     - BWS_ACCESS_TOKEN environment variable set
#     - bws CLI installed
#
# Usage:
#   ./deploy.sh plan
#   ./deploy.sh apply
#   ./deploy.sh destroy
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# =============================================================================
# Auto-Discovery: Determine which secrets provider to use
# =============================================================================

SECRETS_PROVIDER="none"

# Check for OpenBao
if [[ -n "${OPENBAO_ADDR:-}" ]] || [[ -n "${TF_VAR_openbao_address:-}" ]]; then
  SECRETS_PROVIDER="openbao"
  log_info "Detected OpenBao configuration"
fi

# Check for Infisical (if OpenBao not detected)
if [[ "$SECRETS_PROVIDER" == "none" ]] && [[ -n "${BWS_ACCESS_TOKEN:-}" ]]; then
  SECRETS_PROVIDER="infisical"
  log_info "Detected Infisical/BWS configuration"
fi

# Allow explicit override
if [[ -n "${SECRETS_PROVIDER_OVERRIDE:-}" ]]; then
  SECRETS_PROVIDER="$SECRETS_PROVIDER_OVERRIDE"
  log_info "Using override: $SECRETS_PROVIDER"
fi

# =============================================================================
# Load Secrets Based on Provider
# =============================================================================

case "$SECRETS_PROVIDER" in
  openbao)
    log_info "Loading secrets from OpenBao..."

    # Set TF_VAR for OpenBao address
    export TF_VAR_openbao_address="${OPENBAO_ADDR:-${TF_VAR_openbao_address}}"

    # Load AppRole credentials if set as env vars
    if [[ -n "${OPENBAO_ROLE_ID:-}" ]]; then
      export TF_VAR_openbao_role_id="$OPENBAO_ROLE_ID"
    fi

    if [[ -n "${OPENBAO_SECRET_ID:-}" ]]; then
      export TF_VAR_openbao_secret_id="$OPENBAO_SECRET_ID"
    fi

    # Verify credentials are set
    if [[ -z "${TF_VAR_openbao_role_id:-}" ]] || [[ -z "${TF_VAR_openbao_secret_id:-}" ]]; then
      log_error "OpenBao credentials not set"
      log_error "Set OPENBAO_ROLE_ID and OPENBAO_SECRET_ID environment variables"
      exit 1
    fi

    export TF_VAR_secrets_provider="openbao"
    log_info "OpenBao address: ${TF_VAR_openbao_address}"
    ;;

  infisical)
    log_info "Loading secrets from Infisical via BWS..."

    # BWS Secret IDs
    BWS_INFISICAL_CLIENT_ID="${BWS_INFISICAL_CLIENT_ID:-}"
    BWS_INFISICAL_CLIENT_SECRET="${BWS_INFISICAL_CLIENT_SECRET:-}"
    BWS_PROXMOX_API_TOKEN_ID="${BWS_PROXMOX_API_TOKEN_ID:-}"

    if ! command -v bws &> /dev/null; then
      log_error "bws CLI not found"
      log_error "Install it from: https://bitwarden.com/help/secrets-manager-cli/"
      exit 1
    fi

    # Load secrets from BWS if IDs are provided
    if [[ -n "$BWS_INFISICAL_CLIENT_ID" ]]; then
      export TF_VAR_infisical_client_id=$(bws secret get "$BWS_INFISICAL_CLIENT_ID" --output json | jq -r '.value')
    fi

    if [[ -n "$BWS_INFISICAL_CLIENT_SECRET" ]]; then
      export TF_VAR_infisical_client_secret=$(bws secret get "$BWS_INFISICAL_CLIENT_SECRET" --output json | jq -r '.value')
    fi

    if [[ -n "$BWS_PROXMOX_API_TOKEN_ID" ]]; then
      export TF_VAR_proxmox_api_token=$(bws secret get "$BWS_PROXMOX_API_TOKEN_ID" --output json | jq -r '.value')
    fi

    export TF_VAR_secrets_provider="infisical"
    log_info "Infisical secrets loaded"
    ;;

  none)
    log_warn "No secrets provider detected!"
    log_warn "Set OPENBAO_ADDR for OpenBao or BWS_ACCESS_TOKEN for Infisical"
    log_warn "Continuing without auto-loading secrets (manual TF_VAR_* required)"
    ;;
esac

echo ""

# =============================================================================
# Run Terraform
# =============================================================================

COMMAND="${1:-plan}"

case "$COMMAND" in
  plan)
    log_info "Running: terraform plan"
    terraform plan
    ;;
  apply)
    log_info "Running: terraform apply"
    terraform apply
    ;;
  destroy)
    log_info "Running: terraform destroy"
    terraform destroy
    ;;
  init)
    log_info "Running: terraform init"
    terraform init
    ;;
  *)
    echo "Usage: $0 {init|plan|apply|destroy}"
    exit 1
    ;;
esac
