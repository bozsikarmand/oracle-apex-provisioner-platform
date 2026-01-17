#!/bin/bash
################################################################################
# Install Redis 7 for APEX Provisioner Platform
################################################################################

set -euo pipefail

echo "=== Installing Redis ==="

# Variables from environment
REDIS_PASSWORD="${REDIS_PASSWORD:-}"

# Install Redis
apt-get update
apt-get install -y redis-server

# Configure Redis
REDIS_CONF="/etc/redis/redis.conf"

# Bind to localhost only
sed -i 's/^bind .*/bind 127.0.0.1 ::1/' "$REDIS_CONF"

# Set password if provided
if [[ -n "$REDIS_PASSWORD" ]]; then
    if grep -q "^requirepass" "$REDIS_CONF"; then
        sed -i "s/^requirepass .*/requirepass ${REDIS_PASSWORD}/" "$REDIS_CONF"
    else
        echo "requirepass ${REDIS_PASSWORD}" >> "$REDIS_CONF"
    fi
fi

# Enable and start
systemctl enable redis-server
systemctl restart redis-server

# Verify
sleep 2
if [[ -n "$REDIS_PASSWORD" ]]; then
    redis-cli -a "$REDIS_PASSWORD" ping
else
    redis-cli ping
fi

echo "=== Redis installation complete ==="
