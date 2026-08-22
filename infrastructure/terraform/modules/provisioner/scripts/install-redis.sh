#!/bin/bash
################################################################################
# Install Redis 7 for APEX Provisioner Platform (Oracle Linux 9)
################################################################################

set -euo pipefail

echo "=== Installing Redis ==="

# Variables from environment
REDIS_PASSWORD="${REDIS_PASSWORD:-}"
REDIS_PASSWORD_FILE="${REDIS_PASSWORD_FILE:-/var/lib/openbao-agent/rendered/redis-password}"

# Read password from rendered file if env var is empty
if [[ -z "$REDIS_PASSWORD" && -s "$REDIS_PASSWORD_FILE" ]]; then
  REDIS_PASSWORD=$(cat "$REDIS_PASSWORD_FILE")
fi

# Enable and install Redis from EPEL
dnf install -y epel-release
dnf install -y redis

# Configure Redis
REDIS_CONF="/etc/redis/redis.conf"

# Bind to localhost only
sed -i 's/^bind .*/bind 127.0.0.1 -::1/' "$REDIS_CONF"

# Set password if provided
if [[ -n "$REDIS_PASSWORD" ]]; then
    if grep -q "^requirepass" "$REDIS_CONF"; then
        sed -i "s/^requirepass .*/requirepass ${REDIS_PASSWORD}/" "$REDIS_CONF"
    else
        echo "requirepass ${REDIS_PASSWORD}" >> "$REDIS_CONF"
    fi
fi

# Enable and start
systemctl enable redis
systemctl start redis

# Verify
sleep 2
if [[ -n "$REDIS_PASSWORD" ]]; then
    REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli ping 2>/dev/null || echo "Redis started with auth"
else
    redis-cli ping
fi

echo "=== Redis installation complete ==="
