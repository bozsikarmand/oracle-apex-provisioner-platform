#!/bin/bash
set -euo pipefail

# =============================================================================
# APEX Provisioner Platform - Full Stack Deployment
# =============================================================================
# Automates the entire deployment:
#   1. Deploy OpenBao VM (homelab-core)
#   2. Wait for OpenBao to be ready
#   3. Retrieve AppRole credentials
#   4. Create secrets in OpenBao for apex-provisioner
#   5. Deploy apex-provisioner platform
#
# Prerequisites:
#   - BWS_ACCESS_TOKEN environment variable set (for homelab-core deploy)
#   - SSH agent running with keys loaded
#   - tofu/terraform installed
#
# Usage:
#   ./deploy-full-stack.sh           # Full deployment
#   ./deploy-full-stack.sh --skip-openbao   # Skip OpenBao, use existing
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Project paths
HOMELAB_CORE_DIR="/var/home/abozsik/Projects/homelab-core/infrastructure/terraform/environments/prod"
APEX_PROVISIONER_DIR="$SCRIPT_DIR"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }
log_step() { echo -e "\n${BLUE}==>${NC} $1"; }

# =============================================================================
# Configuration (edit these or set as environment variables)
# =============================================================================

# SSH Configuration
SSH_JUMP_HOST="${SSH_JUMP_HOST:-192.168.1.156}"
SSH_USER="${SSH_USER:-deploy}"
SSH_BASTION_USER="${SSH_BASTION_USER:-root}"

# OpenBao Configuration (will be auto-detected after deployment)
OPENBAO_IP="${OPENBAO_IP:-}"
OPENBAO_SECRET_PATH="${OPENBAO_SECRET_PATH:-apex-provisioner}"

# Terraform/Tofu command
TF_CMD="${TF_CMD:-tofu}"
if ! command -v "$TF_CMD" &> /dev/null; then
  TF_CMD="terraform"
fi

# =============================================================================
# Parse arguments
# =============================================================================

SKIP_OPENBAO=false
SKIP_SECRETS=false
DRY_RUN=false

while [[ $# -gt 0 ]]; do
  case $1 in
    --skip-openbao)
      SKIP_OPENBAO=true
      shift
      ;;
    --skip-secrets)
      SKIP_SECRETS=true
      shift
      ;;
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --openbao-ip)
      OPENBAO_IP="$2"
      shift 2
      ;;
    --help)
      echo "Usage: $0 [options]"
      echo ""
      echo "Options:"
      echo "  --skip-openbao     Skip OpenBao deployment (use existing)"
      echo "  --skip-secrets     Skip secret creation in OpenBao"
      echo "  --openbao-ip IP    Use specific OpenBao IP"
      echo "  --dry-run          Show what would be done"
      echo "  --help             Show this help"
      exit 0
      ;;
    *)
      log_error "Unknown option: $1"
      exit 1
      ;;
  esac
done

# =============================================================================
# Helper Functions
# =============================================================================

ssh_openbao() {
  ssh -o StrictHostKeyChecking=no -o ConnectTimeout=10 \
      -J "${SSH_BASTION_USER}@${SSH_JUMP_HOST}" \
      "${SSH_USER}@${OPENBAO_IP}" "$@"
}

wait_for_ssh() {
  local host=$1
  local max_attempts=30
  local attempt=1

  log_info "Waiting for SSH to be available on $host..."
  while [ $attempt -le $max_attempts ]; do
    if ssh -o StrictHostKeyChecking=no -o ConnectTimeout=5 \
           -J "${SSH_BASTION_USER}@${SSH_JUMP_HOST}" \
           "${SSH_USER}@${host}" "echo ok" &>/dev/null; then
      log_info "SSH is ready!"
      return 0
    fi
    echo -n "."
    sleep 10
    ((attempt++))
  done

  log_error "SSH not available after $max_attempts attempts"
  return 1
}

wait_for_openbao() {
  local max_attempts=30
  local attempt=1

  log_info "Waiting for OpenBao to be initialized..."
  while [ $attempt -le $max_attempts ]; do
    if ssh_openbao "test -f ~/.openbao/approle-credentials.json" &>/dev/null; then
      log_info "OpenBao is initialized!"
      return 0
    fi
    echo -n "."
    sleep 10
    ((attempt++))
  done

  log_error "OpenBao not initialized after $max_attempts attempts"
  return 1
}

generate_password() {
  openssl rand -base64 24 | tr -d '/+=' | head -c 24
}

# =============================================================================
# Step 1: Deploy OpenBao VM
# =============================================================================

deploy_openbao() {
  log_step "Step 1: Deploying OpenBao VM (homelab-core)"

  if [ "$SKIP_OPENBAO" = true ]; then
    log_warn "Skipping OpenBao deployment (--skip-openbao)"
    if [ -z "$OPENBAO_IP" ]; then
      log_error "OpenBao IP required when skipping deployment. Use --openbao-ip"
      exit 1
    fi
    return 0
  fi

  if [ ! -d "$HOMELAB_CORE_DIR" ]; then
    log_error "homelab-core directory not found: $HOMELAB_CORE_DIR"
    exit 1
  fi

  cd "$HOMELAB_CORE_DIR"

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would run: ./deploy.sh apply"
    return 0
  fi

  log_info "Running homelab-core terraform..."
  ./deploy.sh apply

  # Get OpenBao IP from terraform output
  OPENBAO_IP=$($TF_CMD output -raw openbao_vm_ip | sed 's|/.*||')
  log_info "OpenBao deployed at: $OPENBAO_IP"

  # Wait for SSH and OpenBao to be ready
  wait_for_ssh "$OPENBAO_IP"
  wait_for_openbao
}

# =============================================================================
# Step 2: Retrieve OpenBao Credentials
# =============================================================================

get_openbao_credentials() {
  log_step "Step 2: Retrieving OpenBao credentials"

  if [ -z "$OPENBAO_IP" ]; then
    # Try to get from terraform output
    cd "$HOMELAB_CORE_DIR"
    OPENBAO_IP=$($TF_CMD output -raw openbao_vm_ip 2>/dev/null | sed 's|/.*||' || echo "")

    if [ -z "$OPENBAO_IP" ]; then
      log_error "Could not determine OpenBao IP. Use --openbao-ip"
      exit 1
    fi
  fi

  log_info "Getting credentials from $OPENBAO_IP..."

  # Get AppRole credentials
  APPROLE_JSON=$(ssh_openbao "cat ~/.openbao/approle-credentials.json")
  OPENBAO_ROLE_ID=$(echo "$APPROLE_JSON" | jq -r '.role_id')
  OPENBAO_SECRET_ID=$(echo "$APPROLE_JSON" | jq -r '.secret_id')

  # Get root token for secret creation
  INIT_JSON=$(ssh_openbao "cat ~/.openbao/init-output.json")
  OPENBAO_ROOT_TOKEN=$(echo "$INIT_JSON" | jq -r '.root_token')

  # Determine protocol (check if TLS enabled)
  if ssh_openbao "test -f /opt/openbao/certs/openbao.crt" &>/dev/null; then
    OPENBAO_ADDR="https://${OPENBAO_IP}:8200"
  else
    OPENBAO_ADDR="http://${OPENBAO_IP}:8200"
  fi

  log_info "OpenBao Address: $OPENBAO_ADDR"
  log_info "Role ID: ${OPENBAO_ROLE_ID:0:8}..."
  log_info "Secret ID: ${OPENBAO_SECRET_ID:0:8}..."
}

# =============================================================================
# Step 3: Create Secrets in OpenBao
# =============================================================================

create_openbao_secrets() {
  log_step "Step 3: Creating secrets in OpenBao for apex-provisioner"

  if [ "$SKIP_SECRETS" = true ]; then
    log_warn "Skipping secret creation (--skip-secrets)"
    return 0
  fi

  # Generate passwords
  DB_PASSWORD=$(generate_password)
  REDIS_PASSWORD=$(generate_password)
  JWT_SECRET=$(openssl rand -base64 48 | tr -d '/+=' | head -c 64)
  CONFIG_ENCRYPTION_KEY=$(openssl rand -base64 32 | tr -d '/+=' | head -c 32)

  log_info "Generated new secrets"

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would create secrets at: secret/${OPENBAO_SECRET_PATH}"
    log_info "  - db-password"
    log_info "  - redis-password"
    log_info "  - jwt-secret"
    log_info "  - config-encryption-key"
    return 0
  fi

  # Create secrets using OpenBao API (via SSH tunnel)
  log_info "Writing secrets to OpenBao..."

  ssh_openbao "
    export BAO_ADDR='http://127.0.0.1:8200'
    export BAO_TOKEN='${OPENBAO_ROOT_TOKEN}'

    # Write secrets to KV v2
    bao kv put secret/${OPENBAO_SECRET_PATH} \\
      db-password='${DB_PASSWORD}' \\
      redis-password='${REDIS_PASSWORD}' \\
      jwt-secret='${JWT_SECRET}' \\
      config-encryption-key='${CONFIG_ENCRYPTION_KEY}'

    echo 'Secrets created successfully'
  "

  log_info "Secrets created at: secret/${OPENBAO_SECRET_PATH}"
}

# =============================================================================
# Step 4: Deploy APEX Provisioner Platform
# =============================================================================

deploy_apex_provisioner() {
  log_step "Step 4: Deploying APEX Provisioner Platform"

  cd "$APEX_PROVISIONER_DIR"

  # Export OpenBao credentials for terraform
  export TF_VAR_openbao_address="$OPENBAO_ADDR"
  export TF_VAR_openbao_role_id="$OPENBAO_ROLE_ID"
  export TF_VAR_openbao_secret_id="$OPENBAO_SECRET_ID"
  export TF_VAR_openbao_secret_path="$OPENBAO_SECRET_PATH"
  export TF_VAR_secrets_provider="openbao"

  log_info "OpenBao credentials configured"

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would run: $TF_CMD init && $TF_CMD apply"
    log_info "With OpenBao at: $OPENBAO_ADDR"
    return 0
  fi

  # Initialize terraform if needed
  if [ ! -d ".terraform" ]; then
    log_info "Initializing terraform..."
    $TF_CMD init
  fi

  log_info "Running terraform apply..."
  $TF_CMD apply

  # Get output
  APEX_IP=$($TF_CMD output -raw vm_ip)
  log_info "APEX Provisioner deployed at: $APEX_IP"
}

# =============================================================================
# Step 5: Verification
# =============================================================================

verify_deployment() {
  log_step "Step 5: Verifying deployment"

  if [ "$DRY_RUN" = true ]; then
    log_info "[DRY-RUN] Would verify endpoints"
    return 0
  fi

  cd "$APEX_PROVISIONER_DIR"
  APEX_IP=$($TF_CMD output -raw vm_ip 2>/dev/null || echo "")

  if [ -z "$APEX_IP" ]; then
    log_warn "Could not get APEX IP from terraform output"
    return 0
  fi

  log_info "Waiting for APEX Provisioner to be ready..."
  sleep 30

  # Check health endpoint via SSH tunnel
  if ssh -o StrictHostKeyChecking=no \
         -J "${SSH_BASTION_USER}@${SSH_JUMP_HOST}" \
         "${SSH_USER}@${APEX_IP}" \
         "curl -s http://localhost:3001/health" &>/dev/null; then
    log_info "APEX Provisioner API is healthy!"
  else
    log_warn "Could not verify API health (may still be starting)"
  fi
}

# =============================================================================
# Summary
# =============================================================================

print_summary() {
  log_step "Deployment Complete!"

  echo ""
  echo "============================================================"
  echo "DEPLOYMENT SUMMARY"
  echo "============================================================"
  echo ""
  echo "OPENBAO:"
  echo "  Address:    $OPENBAO_ADDR"
  echo "  UI:         $OPENBAO_ADDR/ui"
  echo "  Secrets:    secret/${OPENBAO_SECRET_PATH}"
  echo ""

  if [ "$DRY_RUN" = false ]; then
    cd "$APEX_PROVISIONER_DIR"
    APEX_IP=$($TF_CMD output -raw vm_ip 2>/dev/null || echo "N/A")

    echo "APEX PROVISIONER:"
    echo "  IP:         $APEX_IP"
    echo "  Web UI:     http://$APEX_IP"
    echo "  API:        http://$APEX_IP/api"
    echo "  SSH:        ssh -J ${SSH_BASTION_USER}@${SSH_JUMP_HOST} ${SSH_USER}@${APEX_IP}"
    echo ""
    echo "NEXT STEPS:"
    echo "  1. Open http://$APEX_IP in browser"
    echo "  2. Complete the setup wizard"
    echo "  3. Configure OpenBao in the secrets provider step"
  fi

  echo ""
  echo "============================================================"
}

# =============================================================================
# Main
# =============================================================================

main() {
  echo ""
  echo "============================================================"
  echo "APEX PROVISIONER - FULL STACK DEPLOYMENT"
  echo "============================================================"
  echo ""

  if [ "$DRY_RUN" = true ]; then
    log_warn "DRY-RUN MODE - No changes will be made"
  fi

  # Check prerequisites
  if ! command -v "$TF_CMD" &> /dev/null; then
    log_error "Neither tofu nor terraform found in PATH"
    exit 1
  fi

  if ! command -v jq &> /dev/null; then
    log_error "jq not found - please install it"
    exit 1
  fi

  # Run deployment steps
  deploy_openbao
  get_openbao_credentials
  create_openbao_secrets
  deploy_apex_provisioner
  verify_deployment
  print_summary
}

main "$@"
