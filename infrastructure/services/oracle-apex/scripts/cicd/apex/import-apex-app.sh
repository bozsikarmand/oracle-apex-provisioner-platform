#!/bin/bash
################################################################################
# APEX Application Import Script
# Imports APEX applications from SQL files into the database
#
# Usage:
#   ./import-apex-app.sh -a APP_ID [-w WORKSPACE] [-i INPUT_DIR]
#   ./import-apex-app.sh --all [-w WORKSPACE] [-i INPUT_DIR]
#
# Requirements:
#   - SQLcl (sql command)
#   - Oracle Database connection details
################################################################################

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

# Default values
INPUT_DIR="${PROJECT_ROOT}/apex/applications"
WORKSPACE=""
APP_ID=""
IMPORT_ALL=false
OFFSET=0

# Database connection (from environment or defaults)
DB_HOST="${DB_HOST:-192.168.100.30}"
DB_PORT="${DB_PORT:-1521}"
DB_SERVICE="${DB_SERVICE:-FREEPDB1}"
DB_USER="${DB_USER:-APEX_ADMIN}"
DB_PASSWORD="${DB_PASSWORD:-}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

usage() {
    cat << EOF
Usage: $(basename "$0") [OPTIONS]

Import APEX applications from SQL files into the database.

Options:
    -a, --app-id ID       Application ID to import
    --all                 Import all applications from input directory
    -w, --workspace NAME  Target workspace name
    -i, --input DIR       Input directory (default: $INPUT_DIR)
    --offset NUM          Application ID offset for new IDs (default: 0)
    -h, --help            Show this help message

Environment Variables:
    DB_HOST               Database host (default: 192.168.100.30)
    DB_PORT               Database port (default: 1521)
    DB_SERVICE            Database service name (default: FREEPDB1)
    DB_USER               Database user (default: APEX_ADMIN)
    DB_PASSWORD           Database password (required)

Examples:
    # Import single application
    ./import-apex-app.sh -a 100 -w CENTRAL

    # Import all applications
    ./import-apex-app.sh --all -w CENTRAL

    # Import with new application ID (original + offset)
    ./import-apex-app.sh -a 100 -w CENTRAL --offset 1000

EOF
    exit 0
}

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        -a|--app-id)
            APP_ID="$2"
            shift 2
            ;;
        --all)
            IMPORT_ALL=true
            shift
            ;;
        -w|--workspace)
            WORKSPACE="$2"
            shift 2
            ;;
        -i|--input)
            INPUT_DIR="$2"
            shift 2
            ;;
        --offset)
            OFFSET="$2"
            shift 2
            ;;
        -h|--help)
            usage
            ;;
        *)
            log_error "Unknown option: $1"
            usage
            ;;
    esac
done

# Validate inputs
if [[ "$IMPORT_ALL" == "false" && -z "$APP_ID" ]]; then
    log_error "Either --app-id or --all is required"
    usage
fi

if [[ -z "$DB_PASSWORD" ]]; then
    log_error "DB_PASSWORD environment variable is required"
    exit 1
fi

if [[ ! -d "$INPUT_DIR" ]]; then
    log_error "Input directory not found: $INPUT_DIR"
    exit 1
fi

# Check for SQLcl
if ! command -v sql &> /dev/null; then
    log_error "SQLcl (sql) not found. Install from:"
    echo "  https://www.oracle.com/database/sqldeveloper/technologies/sqlcl/"
    exit 1
fi

# Build connection string
CONN_STRING="${DB_USER}/${DB_PASSWORD}@//${DB_HOST}:${DB_PORT}/${DB_SERVICE}"

# Function to import single application
import_app() {
    local app_id="$1"
    local app_dir="${INPUT_DIR}/f${app_id}"

    if [[ ! -d "$app_dir" ]]; then
        log_error "Application directory not found: $app_dir"
        return 1
    fi

    log_info "Importing application $app_id..."

    # Check if this is a split export or single file
    local install_file=""
    if [[ -f "${app_dir}/install.sql" ]]; then
        # Split export
        install_file="install.sql"
    elif [[ -f "${app_dir}/f${app_id}.sql" ]]; then
        # Single file export
        install_file="f${app_id}.sql"
    else
        log_error "No install file found in $app_dir"
        return 1
    fi

    # Build import options
    local import_opts=""
    if [[ -n "$WORKSPACE" ]]; then
        import_opts="$import_opts -workspaceName ${WORKSPACE}"
    fi
    if [[ "$OFFSET" -ne 0 ]]; then
        local new_id=$((app_id + OFFSET))
        import_opts="$import_opts -applicationId ${new_id}"
        log_info "Using new application ID: $new_id (original: $app_id, offset: $OFFSET)"
    fi

    # Run the import
    sql -S "$CONN_STRING" << EOF
set serveroutput on
set feedback on

-- Change to app directory
cd ${app_dir}

-- Import application
@${install_file}

exit;
EOF

    if [[ $? -eq 0 ]]; then
        log_info "Application $app_id imported successfully"
    else
        log_error "Failed to import application $app_id"
        return 1
    fi
}

# Function to import using apex import command (alternative method)
import_app_apex_cmd() {
    local app_id="$1"
    local app_dir="${INPUT_DIR}/f${app_id}"

    log_info "Importing application $app_id using APEX import command..."

    # Find the main SQL file
    local sql_file=""
    if [[ -f "${app_dir}/f${app_id}.sql" ]]; then
        sql_file="${app_dir}/f${app_id}.sql"
    elif [[ -f "${app_dir}/install.sql" ]]; then
        # For split exports, we need to use the install.sql
        sql_file="${app_dir}/install.sql"
    else
        log_error "No SQL file found for application $app_id"
        return 1
    fi

    # Build workspace option
    local ws_opt=""
    if [[ -n "$WORKSPACE" ]]; then
        ws_opt="-workspaceName ${WORKSPACE}"
    fi

    sql -S "$CONN_STRING" << EOF
set serveroutput on
set feedback on

cd ${app_dir}

-- Use APEX import for split exports
apex import -dir . ${ws_opt}

exit;
EOF
}

# Main execution
log_info "Starting APEX import..."
log_info "Input directory: $INPUT_DIR"

if [[ "$IMPORT_ALL" == "true" ]]; then
    log_info "Importing all applications..."

    # Find all application directories
    apps=$(find "$INPUT_DIR" -maxdepth 1 -type d -name "f*" | sort | while read -r dir; do
        basename "$dir" | sed 's/f//'
    done)

    if [[ -z "$apps" ]]; then
        log_warn "No applications found in $INPUT_DIR"
        exit 0
    fi

    # Import each application
    for app in $apps; do
        import_app "$app" || log_warn "Failed to import application $app, continuing..."
    done
else
    import_app "$APP_ID"
fi

log_info "Import complete!"
