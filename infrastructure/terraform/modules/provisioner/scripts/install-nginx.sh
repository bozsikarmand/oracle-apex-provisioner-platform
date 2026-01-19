#!/bin/bash
################################################################################
# Install Nginx as reverse proxy for APEX Provisioner Platform (Oracle Linux 9)
################################################################################

set -euo pipefail

echo "=== Installing Nginx ==="

# Variables from environment
DOMAIN="${DOMAIN:-_}"
API_PORT="${API_PORT:-3001}"

# Install Nginx
dnf install -y nginx

# Create Nginx configuration
cat > /etc/nginx/conf.d/apex-provisioner.conf << EOF
server {
    listen 80;
    server_name ${DOMAIN};

    # Frontend - static files
    location / {
        root /opt/apex-provisioner/apps/web/dist;
        index index.html;
        try_files \$uri \$uri/ /index.html;
    }

    # API proxy
    location /api/ {
        proxy_pass http://127.0.0.1:${API_PORT}/api/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
        proxy_read_timeout 86400;
    }

    # Health check endpoint
    location /health {
        proxy_pass http://127.0.0.1:${API_PORT}/api/health;
    }

    # Gzip compression
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml;
    gzip_min_length 1000;
}
EOF

# Test configuration
nginx -t

# Configure SELinux for Nginx proxy
setsebool -P httpd_can_network_connect 1 2>/dev/null || true

# Open firewall
firewall-cmd --permanent --add-service=http 2>/dev/null || true
firewall-cmd --reload 2>/dev/null || true

# Enable and restart
systemctl enable nginx
systemctl start nginx

echo "=== Nginx installation complete ==="
