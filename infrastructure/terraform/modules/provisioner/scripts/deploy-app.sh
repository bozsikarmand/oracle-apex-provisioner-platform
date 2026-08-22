#!/bin/bash
################################################################################
# Deploy APEX Provisioner Platform Application (Oracle Linux 9)
################################################################################

set -euo pipefail

# Log to file for debugging
exec > >(tee -a /var/log/deploy-app.log) 2>&1
echo "=== Deploy started at $(date) ==="
echo "Environment check:"
echo "  APP_DIR=${APP_DIR:-not set}"
echo "  DB_PASSWORD=${DB_PASSWORD:+[SET]}"
echo "  DB_NAME=${DB_NAME:-not set}"
echo "  DB_USER=${DB_USER:-not set}"
echo "  APP_GIT_REPO=${APP_GIT_REPO:-not set}"

echo "=== Deploying Application ==="

# Variables from environment
APP_DIR="${APP_DIR:-/opt/apex-provisioner}"
DB_PASSWORD="${DB_PASSWORD:-}"
DB_PASSWORD_FILE="${DB_PASSWORD_FILE:-/var/lib/openbao-agent/rendered/db-password}"
DB_NAME="${DB_NAME:-apex_provisioner}"
DB_USER="${DB_USER:-provisioner}"
REDIS_PASSWORD="${REDIS_PASSWORD:-}"
REDIS_PASSWORD_FILE="${REDIS_PASSWORD_FILE:-/var/lib/openbao-agent/rendered/redis-password}"
JWT_SECRET="${JWT_SECRET:-}"
JWT_SECRET_FILE="${JWT_SECRET_FILE:-/var/lib/openbao-agent/rendered/jwt-secret}"
API_PORT="${API_PORT:-3001}"
TERRAFORM_REPO_PATH="${TERRAFORM_REPO_PATH:-/opt/oracle-apex-prod}"
APP_GIT_REPO="${APP_GIT_REPO:-}"

# Read secrets from rendered files if env vars are empty
read_secret() {
  local val="$1" file="$2" desc="$3"
  if [[ -n "$val" ]]; then
    printf '%s' "$val"
    return 0
  fi
  if [[ -s "$file" ]]; then
    cat "$file"
    return 0
  fi
  echo "ERROR: $desc is required (or $file must exist)" >&2
  exit 1
}

DB_PASSWORD=$(read_secret "$DB_PASSWORD" "$DB_PASSWORD_FILE" "DB_PASSWORD")
REDIS_PASSWORD=$(read_secret "$REDIS_PASSWORD" "$REDIS_PASSWORD_FILE" "REDIS_PASSWORD")
JWT_SECRET=$(read_secret "$JWT_SECRET" "$JWT_SECRET_FILE" "JWT_SECRET")

# Infisical configuration (for runtime secret management)
INFISICAL_SITE_URL="${INFISICAL_SITE_URL:-}"
INFISICAL_CLIENT_ID="${INFISICAL_CLIENT_ID:-}"
INFISICAL_CLIENT_SECRET="${INFISICAL_CLIENT_SECRET:-}"

# Proxmox configuration
PROXMOX_ENDPOINT="${PROXMOX_ENDPOINT:-}"
PROXMOX_API_TOKEN="${PROXMOX_API_TOKEN:-}"
PROXMOX_SSH_USER="${PROXMOX_SSH_USER:-root}"

# Cloudflare tunnel
CLOUDFLARE_TUNNEL_TOKEN="${CLOUDFLARE_TUNNEL_TOKEN:-}"

# Build connection strings
DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@localhost:5432/${DB_NAME}"
if [[ -n "$REDIS_PASSWORD" ]]; then
    REDIS_URL="redis://:${REDIS_PASSWORD}@localhost:6379"
else
    REDIS_URL="redis://localhost:6379"
fi

# Deploy key is uploaded separately by Terraform file provisioner to /root/.ssh/deploy_key

# Clone application if git repo provided and not already present
if [[ -n "$APP_GIT_REPO" ]] && [[ ! -f "${APP_DIR}/package.json" ]]; then
    echo "Cloning application from ${APP_GIT_REPO}..."
    git clone "$APP_GIT_REPO" "$APP_DIR"
fi

# Create .env file
mkdir -p "$APP_DIR"
cat > "${APP_DIR}/.env" << ENVEOF
# Database
DATABASE_URL="${DATABASE_URL}"

# Redis
REDIS_URL="${REDIS_URL}"

# API
API_PORT=${API_PORT}
API_HOST=127.0.0.1

# Provisioning - Terraform/OpenTofu
TERRAFORM_REPO_PATH=${TERRAFORM_REPO_PATH}
TERRAFORM_WORK_DIR=/tmp/apex-provisioner

# Proxmox connection
PROXMOX_ENDPOINT=${PROXMOX_ENDPOINT}
PROXMOX_API_TOKEN=${PROXMOX_API_TOKEN}
PROXMOX_SSH_USER=${PROXMOX_SSH_USER}

# Secret Provider: Infisical
INFISICAL_SITE_URL=${INFISICAL_SITE_URL}
INFISICAL_CLIENT_ID=${INFISICAL_CLIENT_ID}
INFISICAL_CLIENT_SECRET=${INFISICAL_CLIENT_SECRET}

# Environment
NODE_ENV=production

# JWT
JWT_SECRET=${JWT_SECRET}

# Config encryption (auto-generated if not set)
CONFIG_ENCRYPTION_KEY=$(openssl rand -hex 32)
ENVEOF

# Set ownership
chown appuser:appuser "${APP_DIR}/.env" 2>/dev/null || true
chmod 600 "${APP_DIR}/.env"

# Check if app source exists
if [[ ! -f "${APP_DIR}/package.json" ]]; then
    echo "Application source not found at ${APP_DIR}"
    echo "Please deploy the application source first"
    echo "You can clone it with:"
    echo "  git clone <repo-url> ${APP_DIR}"
    exit 0
fi

# Set ownership of app directory
chown -R appuser:appuser "$APP_DIR"

# Install dependencies
cd "$APP_DIR"
sudo -u appuser HOME="$APP_DIR" pnpm install

# Generate Prisma client BEFORE building (required for TypeScript compilation)
cd "${APP_DIR}/apps/api"
sudo -u appuser HOME="$APP_DIR" DATABASE_URL="$DATABASE_URL" pnpm db:generate

# Build all packages
cd "$APP_DIR"
sudo -u appuser HOME="$APP_DIR" pnpm build

# Push database schema
cd "${APP_DIR}/apps/api"
sudo -u appuser HOME="$APP_DIR" DATABASE_URL="$DATABASE_URL" pnpm db:push

# Create symlink so dotenv can find .env from apps/api directory
ln -sf "${APP_DIR}/.env" "${APP_DIR}/apps/api/.env"

# Create PM2 ecosystem file
cat > "${APP_DIR}/ecosystem.config.js" << 'PMEOF'
module.exports = {
  apps: [
    {
      name: 'apex-provisioner-api',
      cwd: './apps/api',
      script: 'dist/index.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
};
PMEOF

chown appuser:appuser "${APP_DIR}/ecosystem.config.js"

# Start with PM2
cd "$APP_DIR"
sudo -u appuser HOME="$APP_DIR" pm2 delete apex-provisioner-api 2>/dev/null || true
sudo -u appuser HOME="$APP_DIR" pm2 start ecosystem.config.js
sudo -u appuser HOME="$APP_DIR" pm2 save

# Verify API is running
sleep 3
curl -sf http://127.0.0.1:${API_PORT}/api/health || echo "Warning: API health check failed"

echo "=== Application deployment complete ==="
echo "API running on port ${API_PORT}"
echo "Frontend served via Nginx on port 80"
