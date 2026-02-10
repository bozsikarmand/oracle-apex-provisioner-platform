#!/bin/bash
#
# Configure Portfolio ORDS REST endpoints
# Phase 2: Runs AFTER ORDS is installed and has created ORDS_PUBLIC_USER in the DB
#
# Prerequisites:
#   - install-portfolio-api.sh has already created PORTFOLIO schema + table
#   - ORDS has been installed on the web VM and configured against the DB
#
set -euo pipefail

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info() { echo -e "${BLUE}[INFO]${NC} $(date '+%H:%M:%S') $*"; }
log_success() { echo -e "${GREEN}[SUCCESS]${NC} $(date '+%H:%M:%S') $*"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $(date '+%H:%M:%S') $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $(date '+%H:%M:%S') $*" >&2; }

# Log file
LOG_FILE="/var/log/configure-portfolio-ords.log"
exec > >(tee -a "$LOG_FILE") 2>&1

# Configuration
ORACLE_SID="${1:-FREE}"
ORACLE_PDB="${2:-FREEPDB1}"
SCHEMA_NAME="${3:-PORTFOLIO}"

# Source Oracle environment
if [[ -f /etc/profile.d/oracle.sh ]]; then
    # shellcheck source=/dev/null
    source /etc/profile.d/oracle.sh
fi

if [[ -z "${ORACLE_HOME:-}" ]]; then
    log_error "ORACLE_HOME is not set. Is Oracle Database installed?"
    exit 1
fi

log_info "Configuring Portfolio ORDS REST endpoints"
log_info "  SID: $ORACLE_SID"
log_info "  PDB: $ORACLE_PDB"
log_info "  Schema: $SCHEMA_NAME"

# Create secure temp directory for SQL files
TEMP_DIR=$(mktemp -d)
chmod 750 "$TEMP_DIR"
chown oracle:oinstall "$TEMP_DIR"
trap 'rm -rf "$TEMP_DIR"' EXIT

cat > "$TEMP_DIR/configure_ords.sql" << EOSQL
SET ECHO OFF
SET SERVEROUTPUT ON SIZE UNLIMITED
WHENEVER SQLERROR EXIT SQL.SQLCODE

ALTER SESSION SET CONTAINER = ${ORACLE_PDB};

-- Grant SELECT to ORDS_PUBLIC_USER for REST access
GRANT SELECT ON ${SCHEMA_NAME}.PORTFOLIO_APPS_API TO ORDS_PUBLIC_USER;

-- Allow ORDS_METADATA to execute its procedures when called by SYS
GRANT INHERIT PRIVILEGES ON USER SYS TO ORDS_METADATA;

-- Enable ORDS for schema
BEGIN
    ORDS.ENABLE_SCHEMA(
        p_enabled             => TRUE,
        p_schema              => '${SCHEMA_NAME}',
        p_url_mapping_type    => 'BASE_PATH',
        p_url_mapping_pattern => 'portfolio',
        p_auto_rest_auth      => FALSE
    );
    COMMIT;
    DBMS_OUTPUT.PUT_LINE('ORDS enabled for ${SCHEMA_NAME}');
EXCEPTION
    WHEN OTHERS THEN
        IF SQLCODE = -20001 THEN
            DBMS_OUTPUT.PUT_LINE('ORDS already enabled for ${SCHEMA_NAME}');
        ELSE
            RAISE;
        END IF;
END;
/

-- Create REST module
BEGIN
    ORDS.DEFINE_MODULE(
        p_module_name    => 'api',
        p_base_path      => '/api/',
        p_items_per_page => 25,
        p_status         => 'PUBLISHED',
        p_comments       => 'Portfolio Public API'
    );
    COMMIT;
    DBMS_OUTPUT.PUT_LINE('REST module created');
EXCEPTION
    WHEN OTHERS THEN
        DBMS_OUTPUT.PUT_LINE('REST module may already exist: ' || SQLERRM);
END;
/

-- Create GET /api/apps endpoint
BEGIN
    ORDS.DEFINE_TEMPLATE(
        p_module_name    => 'api',
        p_pattern        => 'apps',
        p_comments       => 'Get all published portfolio apps'
    );
    COMMIT;
    DBMS_OUTPUT.PUT_LINE('REST template created');
EXCEPTION
    WHEN OTHERS THEN
        DBMS_OUTPUT.PUT_LINE('REST template may already exist: ' || SQLERRM);
END;
/

BEGIN
    ORDS.DEFINE_HANDLER(
        p_module_name    => 'api',
        p_pattern        => 'apps',
        p_method         => 'GET',
        p_source_type    => 'json/collection',
        p_source         => 'SELECT * FROM PORTFOLIO_APPS_API',
        p_items_per_page => 100,
        p_comments       => 'Returns all published portfolio applications'
    );
    COMMIT;
    DBMS_OUTPUT.PUT_LINE('REST handler created');
EXCEPTION
    WHEN OTHERS THEN
        DBMS_OUTPUT.PUT_LINE('REST handler may already exist: ' || SQLERRM);
END;
/

-- Create GET /api/apps/:id endpoint for single app
BEGIN
    ORDS.DEFINE_TEMPLATE(
        p_module_name    => 'api',
        p_pattern        => 'apps/:id',
        p_comments       => 'Get single portfolio app by ID'
    );
    COMMIT;
EXCEPTION
    WHEN OTHERS THEN
        NULL;
END;
/

BEGIN
    ORDS.DEFINE_HANDLER(
        p_module_name    => 'api',
        p_pattern        => 'apps/:id',
        p_method         => 'GET',
        p_source_type    => 'json/item',
        p_source         => 'SELECT * FROM PORTFOLIO_APPS_API WHERE id = :id',
        p_comments       => 'Returns single portfolio application'
    );
    COMMIT;
EXCEPTION
    WHEN OTHERS THEN
        NULL;
END;
/

EXIT;
EOSQL

chmod 600 "$TEMP_DIR/configure_ords.sql"
chown oracle:oinstall "$TEMP_DIR/configure_ords.sql"

su - oracle -c "source /etc/profile.d/oracle.sh && export ORACLE_SID=$ORACLE_SID && sqlplus -s / as sysdba @$TEMP_DIR/configure_ords.sql" 2>&1

log_success "Portfolio ORDS REST configuration complete!"
echo ""
echo "REST Endpoints:"
echo "  GET /ords/portfolio/api/apps     - List all published apps"
echo "  GET /ords/portfolio/api/apps/:id - Get single app"
echo ""
echo "Table: $SCHEMA_NAME.PORTFOLIO_APPS"
echo "View:  $SCHEMA_NAME.PORTFOLIO_APPS_API (for public access)"
