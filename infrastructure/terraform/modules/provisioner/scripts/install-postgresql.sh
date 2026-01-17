#!/bin/bash
################################################################################
# Install PostgreSQL 16 for APEX Provisioner Platform
################################################################################

set -euo pipefail

echo "=== Installing PostgreSQL 16 ==="

# Variables from environment
DB_PASSWORD="${DB_PASSWORD:?DB_PASSWORD is required}"
DB_NAME="${DB_NAME:-apex_provisioner}"
DB_USER="${DB_USER:-provisioner}"

# Install PostgreSQL
apt-get update
apt-get install -y postgresql-16 postgresql-contrib-16

# Start and enable
systemctl enable postgresql
systemctl start postgresql

# Wait for PostgreSQL to be ready
sleep 5

# Create user and database
sudo -u postgres psql <<EOF
-- Create user if not exists
DO \$\$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${DB_USER}') THEN
        CREATE USER ${DB_USER} WITH PASSWORD '${DB_PASSWORD}';
    ELSE
        ALTER USER ${DB_USER} WITH PASSWORD '${DB_PASSWORD}';
    END IF;
END
\$\$;

-- Create database if not exists
SELECT 'CREATE DATABASE ${DB_NAME} OWNER ${DB_USER}'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${DB_NAME}')\gexec

-- Grant privileges
GRANT ALL PRIVILEGES ON DATABASE ${DB_NAME} TO ${DB_USER};
EOF

# Configure PostgreSQL for local connections with password
PG_HBA="/etc/postgresql/16/main/pg_hba.conf"
if ! grep -q "host.*${DB_NAME}.*${DB_USER}" "$PG_HBA"; then
    echo "host    ${DB_NAME}    ${DB_USER}    127.0.0.1/32    scram-sha-256" >> "$PG_HBA"
    echo "host    ${DB_NAME}    ${DB_USER}    ::1/128         scram-sha-256" >> "$PG_HBA"
fi

# Restart to apply changes
systemctl restart postgresql

echo "=== PostgreSQL installation complete ==="
echo "Database: ${DB_NAME}"
echo "User: ${DB_USER}"
