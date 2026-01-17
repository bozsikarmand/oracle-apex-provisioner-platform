#!/bin/bash
################################################################################
# Deploy APEX Provisioner Platform Application
################################################################################

set -euo pipefail

echo "=== Deploying Application ==="

# Variables from environment
APP_DIR="${APP_DIR:-/opt/apex-provisioner}"
DB_PASSWORD="${DB_PASSWORD:?DB_PASSWORD is required}"
DB_NAME="${DB_NAME:-apex_provisioner}"
DB_USER="${DB_USER:-provisioner}"
REDIS_PASSWORD="${REDIS_PASSWORD:-}"
API_PORT="${API_PORT:-3001}"
TERRAFORM_REPO_PATH="${TERRAFORM_REPO_PATH:-/opt/oracle-apex-prod}"

# Build connection strings
DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@localhost:5432/${DB_NAME}"
if [[ -n "$REDIS_PASSWORD" ]]; then
    REDIS_URL="redis://:${REDIS_PASSWORD}@localhost:6379"
else
    REDIS_URL="redis://localhost:6379"
fi

# Create .env file
cat > "${APP_DIR}/.env" << EOF
# Database
DATABASE_URL="${DATABASE_URL}"

# Redis
REDIS_URL="${REDIS_URL}"

# API
API_PORT=${API_PORT}
API_HOST=127.0.0.1

# Provisioning
TERRAFORM_REPO_PATH=${TERRAFORM_REPO_PATH}

# Environment
NODE_ENV=production
EOF

# Set ownership
chown appuser:appuser "${APP_DIR}/.env"
chmod 600 "${APP_DIR}/.env"

# Check if app source exists (should be deployed separately or via git)
if [[ ! -f "${APP_DIR}/package.json" ]]; then
    echo "Application source not found at ${APP_DIR}"
    echo "Please deploy the application source first"
    echo "You can clone it with:"
    echo "  git clone <repo-url> ${APP_DIR}"
    exit 0
fi

# Install dependencies and build
cd "$APP_DIR"
sudo -u appuser pnpm install --frozen-lockfile
sudo -u appuser pnpm build

# Generate Prisma client and push schema
cd "${APP_DIR}/apps/api"
sudo -u appuser pnpm db:generate
sudo -u appuser pnpm db:push

# Create PM2 ecosystem file
cat > "${APP_DIR}/ecosystem.config.js" << 'EOF'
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
EOF

chown appuser:appuser "${APP_DIR}/ecosystem.config.js"

# Start with PM2
cd "$APP_DIR"
sudo -u appuser pm2 delete apex-provisioner-api 2>/dev/null || true
sudo -u appuser pm2 start ecosystem.config.js
sudo -u appuser pm2 save

# Verify API is running
sleep 3
curl -sf http://127.0.0.1:${API_PORT}/api/health || echo "Warning: API health check failed"

echo "=== Application deployment complete ==="
echo "API running on port ${API_PORT}"
echo "Frontend served via Nginx on port 80"
