#!/bin/bash
################################################################################
# Install Node.js and PM2 for APEX Provisioner Platform (Oracle Linux 9)
################################################################################

set -euo pipefail

echo "=== Installing Node.js ==="

# Variables from environment
NODE_VERSION="${NODE_VERSION:-20}"
APP_DIR="${APP_DIR:-/opt/apex-provisioner}"

# Install dependencies
dnf install -y curl git

# Install Node.js via NodeSource (download then verify before executing)
SETUP_SCRIPT=$(mktemp /tmp/nodesource-setup-XXXXXX.sh)
curl -fsSL -o "$SETUP_SCRIPT" "https://rpm.nodesource.com/setup_${NODE_VERSION}.x"
# Verify download succeeded and is non-empty
if [[ ! -s "$SETUP_SCRIPT" ]]; then
    echo "ERROR: Failed to download NodeSource setup script"
    rm -f "$SETUP_SCRIPT"
    exit 1
fi
bash "$SETUP_SCRIPT"
rm -f "$SETUP_SCRIPT"
dnf install -y nodejs

# Verify installation
node --version
npm --version

# Install pnpm globally (version 9.x for lockfile compatibility)
npm install -g pnpm@9

# Install PM2 for process management
npm install -g pm2

# Create application directory
mkdir -p "$APP_DIR"

# Create app user
if ! id -u appuser >/dev/null 2>&1; then
    useradd -r -s /bin/bash -d "$APP_DIR" appuser
fi

# Set ownership
chown -R appuser:appuser "$APP_DIR"

# Configure PM2 to start on boot
pm2 startup systemd -u appuser --hp "$APP_DIR" 2>/dev/null || true

echo "=== Node.js installation complete ==="
echo "Node.js: $(node --version)"
echo "pnpm: $(pnpm --version)"
echo "PM2: $(pm2 --version)"
