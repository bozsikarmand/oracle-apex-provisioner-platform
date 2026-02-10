#!/bin/bash
set -euo pipefail

# =============================================================================
# Apex Provisioner Platform - Bootstrap Init
# =============================================================================
# Interactive one-time setup wizard. Collects secrets and configuration,
# generates keys and passwords, encrypts everything with SOPS/age.
#
# Output: bootstrap.enc.yaml (SOPS-encrypted secrets file)
#
# Usage:
#   ./init.sh              # Interactive setup
#   ./init.sh --rekey      # Re-encrypt with new age key
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KEYS_DIR="${SCRIPT_DIR}/.keys"
BOOTSTRAP_YAML="${SCRIPT_DIR}/bootstrap.yaml"
BOOTSTRAP_ENC="${SCRIPT_DIR}/bootstrap.enc.yaml"
SOPS_CONFIG="${SCRIPT_DIR}/.sops.yaml"
AGE_KEY_DIR="${HOME}/.config/sops/age"
AGE_KEY_FILE="${AGE_KEY_DIR}/keys.txt"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

info()  { echo -e "${CYAN}[INFO]${NC} $*"; }
ok()    { echo -e "${GREEN}[OK]${NC} $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*" >&2; }

# =============================================================================
# Prerequisites check
# =============================================================================

check_prerequisites() {
  local missing=()

  for cmd in sops age age-keygen jq ssh-keygen openssl; do
    if ! command -v "$cmd" &>/dev/null; then
      missing+=("$cmd")
    fi
  done

  # Check for tofu or terraform
  if ! command -v tofu &>/dev/null && ! command -v terraform &>/dev/null; then
    missing+=("tofu or terraform")
  fi

  if [[ ${#missing[@]} -gt 0 ]]; then
    error "Missing required tools: ${missing[*]}"
    echo ""
    echo "Install them:"
    echo "  sops:       https://github.com/getsops/sops/releases"
    echo "  age:        https://github.com/FiloSottile/age/releases"
    echo "  jq:         dnf install jq / apt install jq"
    echo "  tofu:       https://opentofu.org/docs/intro/install/"
    exit 1
  fi

  ok "All prerequisites found"
}

# =============================================================================
# Age key generation
# =============================================================================

setup_age_key() {
  if [[ -f "$AGE_KEY_FILE" ]]; then
    info "Age key already exists: $AGE_KEY_FILE"
    AGE_PUBLIC_KEY=$(grep -oP 'public key: \K.*' "$AGE_KEY_FILE" || age-keygen -y "$AGE_KEY_FILE")
  else
    info "Generating age keypair..."
    mkdir -p "$AGE_KEY_DIR"
    age-keygen -o "$AGE_KEY_FILE" 2>&1 | tee /dev/stderr
    chmod 600 "$AGE_KEY_FILE"
    AGE_PUBLIC_KEY=$(age-keygen -y "$AGE_KEY_FILE")
    ok "Age key generated: $AGE_KEY_FILE"
  fi

  echo ""
  info "Age public key: $AGE_PUBLIC_KEY"
}

# =============================================================================
# SSH key generation
# =============================================================================

setup_ssh_keys() {
  mkdir -p "$KEYS_DIR"

  local key_path="${KEYS_DIR}/terraform-deploy"

  if [[ -f "$key_path" ]]; then
    info "SSH deploy key already exists: $key_path"
  else
    info "Generating SSH deploy keypair..."
    ssh-keygen -t ed25519 -f "$key_path" -N "" -C "terraform-deploy@apex-provisioner"
    chmod 600 "$key_path"
    chmod 644 "${key_path}.pub"
    ok "SSH deploy key generated"
  fi

  SSH_PUBLIC_KEY=$(cat "${key_path}.pub")
  SSH_PRIVATE_KEY_PATH="$key_path"
}

# =============================================================================
# Password generation
# =============================================================================

generate_password() {
  openssl rand -base64 32 | tr -d '/+=' | head -c 24
}

# =============================================================================
# Interactive prompts
# =============================================================================

prompt() {
  local var_name="$1" prompt_text="$2" default="${3:-}"
  local value

  if [[ -n "$default" ]]; then
    read -rp "$(echo -e "${CYAN}${prompt_text}${NC} [${default}]: ")" value
    value="${value:-$default}"
  else
    read -rp "$(echo -e "${CYAN}${prompt_text}${NC}: ")" value
  fi

  eval "$var_name=\"$value\""
}

prompt_secret() {
  local var_name="$1" prompt_text="$2" default="${3:-}"
  local value

  if [[ -n "$default" ]]; then
    read -rsp "$(echo -e "${CYAN}${prompt_text}${NC} [****]: ")" value
    echo ""
    value="${value:-$default}"
  else
    read -rsp "$(echo -e "${CYAN}${prompt_text}${NC}: ")" value
    echo ""
  fi

  eval "$var_name=\"$value\""
}

prompt_yes_no() {
  local prompt_text="$1" default="${2:-n}"
  local value

  read -rp "$(echo -e "${CYAN}${prompt_text}${NC} [y/N]: ")" value
  value="${value:-$default}"
  [[ "$value" == "y" || "$value" == "Y" ]]
}

collect_inputs() {
  echo ""
  echo "============================================================"
  echo "  Apex Provisioner Platform - Bootstrap Setup"
  echo "============================================================"
  echo ""
  echo "This wizard collects the configuration needed to deploy"
  echo "your infrastructure. Everything will be encrypted with SOPS/age."
  echo ""

  # --- Proxmox ---
  echo -e "\n${GREEN}--- Proxmox Configuration ---${NC}"
  prompt PROXMOX_ENDPOINT "Proxmox API endpoint" "https://192.168.1.156:8006"
  prompt PROXMOX_NODE "Proxmox node name" "tir"
  prompt_secret PROXMOX_API_TOKEN "Proxmox API token (user@realm!tokenid=secret)"
  prompt PROXMOX_SSH_USER "Proxmox SSH user" "root"

  # --- Network ---
  echo -e "\n${GREEN}--- Network Configuration ---${NC}"
  prompt NETWORK_BRIDGE "VM network bridge" "vmbr1"
  prompt GATEWAY "Network gateway" "192.168.100.1"
  prompt OPENBAO_IP "OpenBao VM IP (CIDR)" "192.168.100.20/24"
  prompt PROXY_IP "Proxy VM IP (CIDR)" "192.168.100.10/24"

  # --- Domain ---
  echo -e "\n${GREEN}--- Domain Configuration ---${NC}"
  prompt DOMAIN "Domain name" "armands.dev"

  # --- Cloudflare (optional) ---
  echo -e "\n${GREEN}--- Cloudflare (optional) ---${NC}"
  if prompt_yes_no "Configure Cloudflare tunnel?"; then
    HAS_CLOUDFLARE=true
    prompt_secret CLOUDFLARE_TUNNEL_TOKEN "Cloudflare tunnel token"
    if prompt_yes_no "Add Cloudflare origin certificate?"; then
      echo "Paste origin certificate (PEM), then press Enter and Ctrl-D:"
      CLOUDFLARE_ORIGIN_CERT=$(cat)
      echo "Paste origin private key (PEM), then press Enter and Ctrl-D:"
      CLOUDFLARE_ORIGIN_KEY=$(cat)
    else
      CLOUDFLARE_ORIGIN_CERT=""
      CLOUDFLARE_ORIGIN_KEY=""
    fi
  else
    HAS_CLOUDFLARE=false
    CLOUDFLARE_TUNNEL_TOKEN=""
    CLOUDFLARE_ORIGIN_CERT=""
    CLOUDFLARE_ORIGIN_KEY=""
  fi

  # --- Passwords ---
  echo -e "\n${GREEN}--- Passwords ---${NC}"
  info "Generating random passwords (press Enter to accept, or type your own)..."

  local generated
  generated=$(generate_password)
  prompt OPENBAO_ADMIN_PASSWORD "OpenBao admin password" "$generated"

  # --- APEX (optional) ---
  echo -e "\n${GREEN}--- Oracle APEX (optional) ---${NC}"
  if prompt_yes_no "Configure Oracle APEX secrets?"; then
    HAS_APEX=true
    prompt APEX_ADMIN_EMAIL "APEX admin email" "admin@${DOMAIN}"
    prompt APEX_WORKSPACE_NAME "APEX workspace name" "CENTRAL"
    prompt APEX_DEV_USERNAME "APEX developer username" "developer"
    prompt APEX_DEV_EMAIL "APEX developer email" "dev@${DOMAIN}"
  else
    HAS_APEX=false
  fi
}

# =============================================================================
# Create bootstrap.yaml
# =============================================================================

create_bootstrap_yaml() {
  info "Creating bootstrap.yaml..."

  cat > "$BOOTSTRAP_YAML" <<YAML
# =============================================================================
# Apex Provisioner Platform - Bootstrap Secrets
# =============================================================================
# THIS FILE WILL BE ENCRYPTED. Do not commit the unencrypted version.
# Encrypted version: bootstrap.enc.yaml
# =============================================================================

# Proxmox
proxmox_endpoint: "${PROXMOX_ENDPOINT}"
proxmox_node: "${PROXMOX_NODE}"
proxmox_api_token: "${PROXMOX_API_TOKEN}"
proxmox_ssh_user: "${PROXMOX_SSH_USER}"

# Network
network_bridge: "${NETWORK_BRIDGE}"
gateway: "${GATEWAY}"
openbao_ip: "${OPENBAO_IP}"
proxy_ip: "${PROXY_IP}"

# Domain
domain: "${DOMAIN}"

# Cloudflare
cloudflare_tunnel_token: "${CLOUDFLARE_TUNNEL_TOKEN}"
cloudflare_origin_cert: |
$(echo "${CLOUDFLARE_ORIGIN_CERT}" | sed 's/^/  /')
cloudflare_origin_key: |
$(echo "${CLOUDFLARE_ORIGIN_KEY}" | sed 's/^/  /')

# OpenBao
openbao_admin_password: "${OPENBAO_ADMIN_PASSWORD}"
openbao_approle_role_id: ""
openbao_approle_secret_id: ""

# SSH
ssh_deploy_public_key: "${SSH_PUBLIC_KEY}"
ssh_deploy_private_key_path: "${SSH_PRIVATE_KEY_PATH}"
YAML

  # Add APEX section if configured
  if [[ "$HAS_APEX" == "true" ]]; then
    cat >> "$BOOTSTRAP_YAML" <<YAML

# Oracle APEX
apex_admin_email: "${APEX_ADMIN_EMAIL}"
apex_workspace_name: "${APEX_WORKSPACE_NAME}"
apex_dev_username: "${APEX_DEV_USERNAME}"
apex_dev_email: "${APEX_DEV_EMAIL}"
YAML
  fi

  ok "bootstrap.yaml created"
}

# =============================================================================
# Create .sops.yaml config
# =============================================================================

create_sops_config() {
  info "Creating .sops.yaml..."

  cat > "$SOPS_CONFIG" <<YAML
creation_rules:
  - age: >-
      ${AGE_PUBLIC_KEY}
YAML

  ok ".sops.yaml created"
}

# =============================================================================
# Encrypt with SOPS
# =============================================================================

encrypt_bootstrap() {
  info "Encrypting bootstrap.yaml with SOPS/age..."

  cd "$SCRIPT_DIR"
  sops --encrypt "$BOOTSTRAP_YAML" > "$BOOTSTRAP_ENC"

  # Remove unencrypted file
  rm -f "$BOOTSTRAP_YAML"

  ok "bootstrap.enc.yaml created (unencrypted version removed)"
}

# =============================================================================
# Main
# =============================================================================

main() {
  echo ""
  info "Checking prerequisites..."
  check_prerequisites

  # Handle --rekey flag
  if [[ "${1:-}" == "--rekey" ]]; then
    if [[ ! -f "$BOOTSTRAP_ENC" ]]; then
      error "No bootstrap.enc.yaml found to re-key"
      exit 1
    fi
    setup_age_key
    create_sops_config
    info "Re-encrypting with new age key..."
    cd "$SCRIPT_DIR"
    sops updatekeys "$BOOTSTRAP_ENC"
    ok "Re-keyed successfully"
    exit 0
  fi

  # Check if already initialized
  if [[ -f "$BOOTSTRAP_ENC" ]]; then
    warn "bootstrap.enc.yaml already exists!"
    if ! prompt_yes_no "Overwrite and reinitialize?"; then
      echo "Aborted."
      exit 0
    fi
  fi

  setup_age_key
  setup_ssh_keys
  collect_inputs
  create_sops_config
  create_bootstrap_yaml
  encrypt_bootstrap

  echo ""
  echo "============================================================"
  echo -e "  ${GREEN}Bootstrap initialization complete!${NC}"
  echo "============================================================"
  echo ""
  echo "Files created:"
  echo "  ${SCRIPT_DIR}/bootstrap.enc.yaml  (encrypted secrets)"
  echo "  ${SCRIPT_DIR}/.sops.yaml          (SOPS config)"
  echo "  ${KEYS_DIR}/terraform-deploy      (SSH deploy key)"
  echo "  ${AGE_KEY_FILE}                   (age private key)"
  echo ""
  echo "Next steps:"
  echo "  1. Copy SSH public key to Proxmox:"
  echo "     ssh-copy-id -i ${KEYS_DIR}/terraform-deploy.pub ${PROXMOX_SSH_USER}@$(echo "$PROXMOX_ENDPOINT" | sed 's|https\?://||;s|:.*||')"
  echo ""
  echo "  2. Deploy infrastructure:"
  echo "     cd ${SCRIPT_DIR}"
  echo "     ./deploy.sh bootstrap"
  echo ""
  echo "  To edit secrets later:"
  echo "     sops ${BOOTSTRAP_ENC}"
  echo "============================================================"
}

main "$@"
