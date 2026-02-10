#!/bin/bash
################################################################################
# Flyway Migration Wrapper Script
# Manages database schema migrations using Flyway
#
# Usage:
#   ./flyway.sh migrate              # Apply pending migrations
#   ./flyway.sh info                 # Show migration status
#   ./flyway.sh validate             # Validate migrations
#   ./flyway.sh repair               # Repair migration history
#   ./flyway.sh baseline             # Baseline existing database
#   ./flyway.sh clean                # Drop all objects (DANGEROUS!)
#   ./flyway.sh create NAME          # Create new migration file
#
# Requirements:
#   - Flyway CLI or Docker
#   - Oracle Database connection details
################################################################################

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

# Flyway configuration
MIGRATIONS_DIR="${SCRIPT_DIR}/sql"
CONF_DIR="${SCRIPT_DIR}/conf"
FLYWAY_VERSION="${FLYWAY_VERSION:-10}"

# Database connection (from environment or defaults)
DB_HOST="${DB_HOST:-192.168.100.30}"
DB_PORT="${DB_PORT:-1521}"
DB_SERVICE="${DB_SERVICE:-FREEPDB1}"
DB_USER="${DB_USER:-CENTRAL}"
DB_PASSWORD="${DB_PASSWORD:-}"
SCHEMA="${FLYWAY_SCHEMA:-${DB_USER}}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }
log_debug() { echo -e "${BLUE}[DEBUG]${NC} $1"; }

usage() {
    cat << EOF
Usage: $(basename "$0") COMMAND [OPTIONS]

Flyway migration management for Oracle APEX schema.

Commands:
    migrate             Apply all pending migrations
    info                Show migration status
    validate            Validate applied migrations
    repair              Repair migration history table
    baseline            Baseline existing database (VERSION optional)
    clean               Drop all schema objects (DANGEROUS!)
    create NAME         Create new migration file

Options:
    -t, --target VER    Target version for migrate
    -e, --env ENV       Environment (prod/dev/staging)
    -d, --dry-run       Show what would be done without executing
    --docker            Use Docker instead of local Flyway
    -h, --help          Show this help message

Environment Variables:
    DB_HOST             Database host (default: 192.168.100.30)
    DB_PORT             Database port (default: 1521)
    DB_SERVICE          Database service name (default: FREEPDB1)
    DB_USER             Database user/schema (default: CENTRAL)
    DB_PASSWORD         Database password (required)
    FLYWAY_SCHEMA       Schema to migrate (default: same as DB_USER)

Migration Naming Convention:
    V{version}__{description}.sql     - Versioned migration
    R__{description}.sql              - Repeatable migration
    U{version}__{description}.sql     - Undo migration

Examples:
    # Apply pending migrations
    ./flyway.sh migrate

    # Show current status
    ./flyway.sh info

    # Create new migration
    ./flyway.sh create add_audit_columns

    # Migrate to specific version
    ./flyway.sh migrate -t 3

    # Use Docker for Flyway
    ./flyway.sh --docker migrate
EOF
    exit 0
}

# Determine next version number
get_next_version() {
    local last_version
    last_version=$(find "$MIGRATIONS_DIR" -name "V*__*.sql" 2>/dev/null | \
        sed -n 's/.*V\([0-9]*\)__.*/\1/p' | \
        sort -n | tail -1)

    if [[ -z "$last_version" ]]; then
        echo "1"
    else
        echo $((last_version + 1))
    fi
}

# Create new migration file
create_migration() {
    local name="$1"
    local version
    version=$(get_next_version)

    # Sanitize name (replace spaces with underscores)
    name=$(echo "$name" | tr ' ' '_' | tr '[:upper:]' '[:lower:]')

    local filename="V${version}__${name}.sql"
    local filepath="${MIGRATIONS_DIR}/${filename}"

    cat > "$filepath" << EOF
-- Migration: ${name}
-- Version: ${version}
-- Created: $(date -Iseconds)
-- Author: $(whoami)

-- Description:
-- TODO: Add description here

-- Migration SQL:

EOF

    log_info "Created migration file: $filename"
    log_info "Path: $filepath"
}

# Build JDBC URL
get_jdbc_url() {
    echo "jdbc:oracle:thin:@//${DB_HOST}:${DB_PORT}/${DB_SERVICE}"
}

# Run Flyway with Docker
run_flyway_docker() {
    local cmd="$1"
    shift

    local jdbc_url
    jdbc_url=$(get_jdbc_url)

    docker run --rm \
        -v "${MIGRATIONS_DIR}:/flyway/sql" \
        -v "${CONF_DIR}:/flyway/conf" \
        "flyway/flyway:${FLYWAY_VERSION}" \
        -url="$jdbc_url" \
        -user="$DB_USER" \
        -password="$DB_PASSWORD" \
        -schemas="$SCHEMA" \
        -locations="filesystem:/flyway/sql" \
        -connectRetries=3 \
        "$cmd" "$@"
}

# Run Flyway locally
run_flyway_local() {
    local cmd="$1"
    shift

    if ! command -v flyway &> /dev/null; then
        log_error "Flyway not found. Install from:"
        echo "  https://flywaydb.org/download"
        echo ""
        echo "Or use --docker flag to run with Docker"
        exit 1
    fi

    local jdbc_url
    jdbc_url=$(get_jdbc_url)

    flyway \
        -url="$jdbc_url" \
        -user="$DB_USER" \
        -password="$DB_PASSWORD" \
        -schemas="$SCHEMA" \
        -locations="filesystem:${MIGRATIONS_DIR}" \
        -connectRetries=3 \
        "$cmd" "$@"
}

# Main Flyway runner
run_flyway() {
    if [[ "$USE_DOCKER" == "true" ]]; then
        run_flyway_docker "$@"
    else
        run_flyway_local "$@"
    fi
}

# Parse arguments
COMMAND=""
TARGET_VERSION=""
DRY_RUN=false
USE_DOCKER=false
EXTRA_ARGS=()

while [[ $# -gt 0 ]]; do
    case $1 in
        migrate|info|validate|repair|baseline|clean)
            COMMAND="$1"
            shift
            ;;
        create)
            COMMAND="create"
            if [[ -n "${2:-}" && ! "$2" =~ ^- ]]; then
                MIGRATION_NAME="$2"
                shift 2
            else
                log_error "Migration name required for create command"
                exit 1
            fi
            ;;
        -t|--target)
            TARGET_VERSION="$2"
            shift 2
            ;;
        -e|--env)
            ENV="$2"
            shift 2
            ;;
        -d|--dry-run)
            DRY_RUN=true
            shift
            ;;
        --docker)
            USE_DOCKER=true
            shift
            ;;
        -h|--help)
            usage
            ;;
        *)
            EXTRA_ARGS+=("$1")
            shift
            ;;
    esac
done

# Validate command
if [[ -z "$COMMAND" ]]; then
    log_error "Command required"
    usage
fi

# Validate password
if [[ "$COMMAND" != "create" && -z "$DB_PASSWORD" ]]; then
    log_error "DB_PASSWORD environment variable is required"
    exit 1
fi

# Execute command
case $COMMAND in
    create)
        create_migration "$MIGRATION_NAME"
        ;;
    migrate)
        log_info "Running migrations..."
        log_info "Database: ${DB_HOST}:${DB_PORT}/${DB_SERVICE}"
        log_info "Schema: $SCHEMA"

        flyway_args=()
        if [[ -n "$TARGET_VERSION" ]]; then
            flyway_args+=("-target=$TARGET_VERSION")
        fi
        if [[ "$DRY_RUN" == "true" ]]; then
            flyway_args+=("-dryRunOutput=/dev/stdout")
        fi

        run_flyway migrate "${flyway_args[@]}" "${EXTRA_ARGS[@]}"
        ;;
    info)
        log_info "Migration status for $SCHEMA"
        run_flyway info "${EXTRA_ARGS[@]}"
        ;;
    validate)
        log_info "Validating migrations..."
        run_flyway validate "${EXTRA_ARGS[@]}"
        ;;
    repair)
        log_info "Repairing migration history..."
        run_flyway repair "${EXTRA_ARGS[@]}"
        ;;
    baseline)
        log_info "Baselining database..."
        run_flyway baseline "${EXTRA_ARGS[@]}"
        ;;
    clean)
        log_warn "This will DROP ALL OBJECTS in schema $SCHEMA!"
        read -p "Are you sure? (type 'yes' to confirm): " confirm
        if [[ "$confirm" == "yes" ]]; then
            run_flyway clean "${EXTRA_ARGS[@]}"
        else
            log_info "Clean cancelled"
        fi
        ;;
    *)
        log_error "Unknown command: $COMMAND"
        usage
        ;;
esac
