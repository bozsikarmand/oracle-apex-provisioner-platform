#!/bin/bash
################################################################################
# Install PostgreSQL 16 for APEX Provisioner Platform (Oracle Linux 9)
################################################################################

set -euo pipefail

echo "=== Installing PostgreSQL 16 ==="

# Variables from environment
DB_PASSWORD="${DB_PASSWORD:-}"
DB_PASSWORD_FILE="${DB_PASSWORD_FILE:-/var/lib/openbao-agent/rendered/db-password}"
DB_NAME="${DB_NAME:-apex_provisioner}"
DB_USER="${DB_USER:-provisioner}"

# Read password from rendered file if env var is empty
if [[ -z "$DB_PASSWORD" && -s "$DB_PASSWORD_FILE" ]]; then
  DB_PASSWORD=$(cat "$DB_PASSWORD_FILE")
fi

if [[ -z "$DB_PASSWORD" ]]; then
  echo "ERROR: DB_PASSWORD is required (or $DB_PASSWORD_FILE must exist)" >&2
  exit 1
fi

# Install PostgreSQL 16 module
dnf module disable -y postgresql 2>/dev/null || true
dnf install -y https://download.postgresql.org/pub/repos/yum/reporpms/EL-9-x86_64/pgdg-redhat-repo-latest.noarch.rpm || true
dnf -qy module disable postgresql
dnf install -y postgresql16-server postgresql16-contrib

# Initialize database
/usr/pgsql-16/bin/postgresql-16-setup initdb

# Start and enable
systemctl enable postgresql-16
systemctl start postgresql-16

# Wait for PostgreSQL to be ready
sleep 5

# Create user and database
sudo -u postgres /usr/pgsql-16/bin/psql <<EOSQL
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
EOSQL

# Configure PostgreSQL for local connections with password
PG_HBA="/var/lib/pgsql/16/data/pg_hba.conf"
if ! grep -q "host.*${DB_NAME}.*${DB_USER}" "$PG_HBA"; then
    echo "host    ${DB_NAME}    ${DB_USER}    127.0.0.1/32    scram-sha-256" >> "$PG_HBA"
    echo "host    ${DB_NAME}    ${DB_USER}    ::1/128         scram-sha-256" >> "$PG_HBA"
fi

# Restart to apply changes
systemctl restart postgresql-16

echo "=== PostgreSQL installation complete ==="
echo "Database: ${DB_NAME}"
echo "User: ${DB_USER}"
