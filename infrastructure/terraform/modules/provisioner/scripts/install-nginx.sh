#!/bin/bash
################################################################################
# Install Nginx as reverse proxy for APEX Provisioner Platform
################################################################################

set -euo pipefail

echo "=== Installing Nginx ==="

# Variables from environment
DOMAIN="${DOMAIN:-_}"
API_PORT="${API_PORT:-3001}"

# Install Nginx
apt-get update
apt-get install -y nginx

# Create Nginx configuration
cat > /etc/nginx/sites-available/apex-provisioner << EOF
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

# Enable site
ln -sf /etc/nginx/sites-available/apex-provisioner /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default

# Test configuration
nginx -t

# Enable and restart
systemctl enable nginx
systemctl restart nginx

echo "=== Nginx installation complete ==="
