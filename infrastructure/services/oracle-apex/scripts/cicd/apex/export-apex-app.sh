#!/bin/bash
################################################################################
# APEX Application Export Script
# Exports APEX applications to SQL files for version control
#
# Usage:
#   ./export-apex-app.sh -a APP_ID [-w WORKSPACE] [-o OUTPUT_DIR]
#   ./export-apex-app.sh --all [-w WORKSPACE] [-o OUTPUT_DIR]
#
# Requirements:
#   - SQLcl (sql command)
#   - Oracle Database connection details
################################################################################

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

# Default values
OUTPUT_DIR="${PROJECT_ROOT}/apex/applications"
WORKSPACE=""
APP_ID=""
EXPORT_ALL=false
SPLIT_FILES=true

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

Export APEX applications to SQL files for version control.

Options:
    -a, --app-id ID       Application ID to export
    --all                 Export all applications in workspace
    -w, --workspace NAME  Workspace name (default: from DB_USER)
    -o, --output DIR      Output directory (default: $OUTPUT_DIR)
    --no-split            Export as single file (default: split into components)
    -h, --help            Show this help message

Environment Variables:
    DB_HOST               Database host (default: 192.168.100.30)
    DB_PORT               Database port (default: 1521)
    DB_SERVICE            Database service name (default: FREEPDB1)
    DB_USER               Database user (default: APEX_ADMIN)
    DB_PASSWORD           Database password (required)

Examples:
    # Export single application
    ./export-apex-app.sh -a 100 -w CENTRAL

    # Export all applications from workspace
    ./export-apex-app.sh --all -w CENTRAL

    # Export to custom directory
    ./export-apex-app.sh -a 100 -o ./exports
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
            EXPORT_ALL=true
            shift
            ;;
        -w|--workspace)
            WORKSPACE="$2"
            shift 2
            ;;
        -o|--output)
            OUTPUT_DIR="$2"
            shift 2
            ;;
        --no-split)
            SPLIT_FILES=false
            shift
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
if [[ "$EXPORT_ALL" == "false" && -z "$APP_ID" ]]; then
    log_error "Either --app-id or --all is required"
    usage
fi

if [[ -z "$DB_PASSWORD" ]]; then
    log_error "DB_PASSWORD environment variable is required"
    exit 1
fi

# Check for SQLcl
if ! command -v sql &> /dev/null; then
    log_error "SQLcl (sql) not found. Install from:"
    echo "  https://www.oracle.com/database/sqldeveloper/technologies/sqlcl/"
    exit 1
fi

# Create output directory
mkdir -p "$OUTPUT_DIR"

# Build connection string
CONN_STRING="${DB_USER}/${DB_PASSWORD}@//${DB_HOST}:${DB_PORT}/${DB_SERVICE}"

# Function to export single application
export_app() {
    local app_id="$1"
    local app_dir="${OUTPUT_DIR}/f${app_id}"

    log_info "Exporting application $app_id..."

    # Create app directory
    mkdir -p "$app_dir"

    if [[ "$SPLIT_FILES" == "true" ]]; then
        # Export as split files (better for version control)
        sql -S "$CONN_STRING" << EOF
set serveroutput on
set feedback off

-- Change to app directory
cd ${app_dir}

-- Export application with split
apex export -applicationid ${app_id} -split -skipExportDate -expOriginalIds

exit;
EOF
    else
        # Export as single file
        sql -S "$CONN_STRING" << EOF
set serveroutput on
set feedback off

-- Change to app directory
cd ${app_dir}

-- Export application
apex export -applicationid ${app_id} -skipExportDate -expOriginalIds

exit;
EOF
    fi

    if [[ $? -eq 0 ]]; then
        log_info "Application $app_id exported to $app_dir"
    else
        log_error "Failed to export application $app_id"
        return 1
    fi
}

# Function to get all application IDs in workspace
get_workspace_apps() {
    local workspace="$1"

    sql -S "$CONN_STRING" << EOF
set heading off
set feedback off
set pagesize 0

SELECT application_id
FROM apex_applications
WHERE workspace = UPPER('${workspace}')
ORDER BY application_id;

exit;
EOF
}

# Main execution
log_info "Starting APEX export..."
log_info "Output directory: $OUTPUT_DIR"

if [[ "$EXPORT_ALL" == "true" ]]; then
    if [[ -z "$WORKSPACE" ]]; then
        log_error "Workspace is required when using --all"
        exit 1
    fi

    log_info "Fetching applications from workspace: $WORKSPACE"

    # Get list of applications
    apps=$(get_workspace_apps "$WORKSPACE")

    if [[ -z "$apps" ]]; then
        log_warn "No applications found in workspace $WORKSPACE"
        exit 0
    fi

    # Export each application
    for app in $apps; do
        export_app "$app"
    done
else
    export_app "$APP_ID"
fi

log_info "Export complete!"

# Create manifest file
MANIFEST_FILE="${OUTPUT_DIR}/manifest.json"
log_info "Creating manifest: $MANIFEST_FILE"

cat > "$MANIFEST_FILE" << EOF
{
    "exported_at": "$(date -Iseconds)",
    "workspace": "${WORKSPACE:-unknown}",
    "applications": [
$(find "$OUTPUT_DIR" -maxdepth 1 -type d -name "f*" | sort | while read -r dir; do
    app_id=$(basename "$dir" | sed 's/f//')
    echo "        {\"id\": $app_id, \"path\": \"$(basename "$dir")\"},"
done | sed '$ s/,$//')
    ]
}
EOF

log_info "Done!"
