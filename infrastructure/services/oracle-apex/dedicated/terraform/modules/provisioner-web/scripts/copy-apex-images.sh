#!/bin/bash
#
# Copy APEX Static Files from Database VM
# This script copies APEX images from the DB server to the Web server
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

# Log file for remote monitoring
LOG_FILE="/var/log/copy-apex-images.log"
exec > >(tee -a "$LOG_FILE") 2>&1

# Default values
DB_VM_IP=""
SSH_KEY_PATH=""
APEX_IMAGES_SOURCE="/opt/oracle/apex/images"
APEX_IMAGES_DEST="/opt/ords/images"
SSH_USER="deploy"
MAX_RETRIES=3
RETRY_DELAY=10

# Parse arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        --db-ip) DB_VM_IP="$2"; shift 2 ;;
        --ssh-key) SSH_KEY_PATH="$2"; shift 2 ;;
        --source) APEX_IMAGES_SOURCE="$2"; shift 2 ;;
        --dest) APEX_IMAGES_DEST="$2"; shift 2 ;;
        --ssh-user) SSH_USER="$2"; shift 2 ;;
        *) log_error "Unknown option: $1"; exit 1 ;;
    esac
done

# Validate
if [[ -z "$DB_VM_IP" ]]; then
    log_error "Database VM IP is required (--db-ip)"
    exit 1
fi

log_info "Copying APEX static files from Database VM"
log_info "  Source: ${SSH_USER}@${DB_VM_IP}:${APEX_IMAGES_SOURCE}"
log_info "  Destination: ${APEX_IMAGES_DEST}"

# Find SSH key - try multiple locations
find_ssh_key() {
    local key_paths=(
        "$SSH_KEY_PATH"
        "/tmp/db-access-key"
        "/home/${SSH_USER}/.ssh/id_ed25519"
        "/home/${SSH_USER}/.ssh/id_rsa"
        "/root/.ssh/id_ed25519"
        "/root/.ssh/id_rsa"
    )

    for key in "${key_paths[@]}"; do
        if [[ -n "$key" ]] && [[ -f "$key" ]]; then
            log_info "Found SSH key: $key"
            echo "$key"
            return 0
        fi
    done

    return 1
}

# Find available SSH key
if [[ -z "$SSH_KEY_PATH" ]] || [[ ! -f "$SSH_KEY_PATH" ]]; then
    log_info "Looking for available SSH key..."
    SSH_KEY_PATH=$(find_ssh_key) || {
        log_error "No SSH key found. Checked: /tmp/db-access-key, ~/.ssh/id_ed25519, ~/.ssh/id_rsa"
        exit 1
    }
fi

# Verify SSH key permissions
if [[ -f "$SSH_KEY_PATH" ]]; then
    chmod 600 "$SSH_KEY_PATH" 2>/dev/null || true
    log_info "Using SSH key: $SSH_KEY_PATH"
else
    log_error "SSH key not found: $SSH_KEY_PATH"
    exit 1
fi

# SSH options for all commands
SSH_OPTS="-i $SSH_KEY_PATH -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=30 -o BatchMode=yes"

# Test connection with retries
test_connection() {
    local attempt=1
    while [[ $attempt -le $MAX_RETRIES ]]; do
        log_info "Testing connection to Database VM (attempt $attempt/$MAX_RETRIES)..."
        if ssh $SSH_OPTS "${SSH_USER}@${DB_VM_IP}" "test -d $APEX_IMAGES_SOURCE" 2>/dev/null; then
            log_success "Connection to DB VM successful"
            return 0
        fi
        log_warn "Connection attempt $attempt failed, waiting ${RETRY_DELAY}s..."
        sleep $RETRY_DELAY
        ((attempt++))
    done
    return 1
}

if ! test_connection; then
    log_error "Cannot access APEX images on Database VM after $MAX_RETRIES attempts"
    log_error "  SSH command: ssh $SSH_OPTS ${SSH_USER}@${DB_VM_IP} test -d $APEX_IMAGES_SOURCE"
    log_error "Make sure:"
    log_error "  1. DB VM is accessible from Web VM"
    log_error "  2. APEX is installed on DB VM"
    log_error "  3. SSH key is correct"
    exit 1
fi

# Create destination directory
mkdir -p "$APEX_IMAGES_DEST"

# Get size of source
SOURCE_SIZE=$(ssh $SSH_OPTS "${SSH_USER}@${DB_VM_IP}" "du -sh $APEX_IMAGES_SOURCE" 2>/dev/null | cut -f1 || echo "unknown")
log_info "APEX images size: $SOURCE_SIZE"

# Copy using rsync for efficiency (or tar+ssh if rsync not available)
copy_images() {
    log_info "Copying APEX images..."

    if command -v rsync &> /dev/null; then
        log_info "Using rsync for copy..."
        rsync -az --info=progress2 -e "ssh $SSH_OPTS" \
            "${SSH_USER}@${DB_VM_IP}:${APEX_IMAGES_SOURCE}/" "$APEX_IMAGES_DEST/"
    else
        log_info "Using tar+ssh for copy (rsync not available)..."
        ssh $SSH_OPTS "${SSH_USER}@${DB_VM_IP}" \
            "tar -czf - -C $(dirname $APEX_IMAGES_SOURCE) $(basename $APEX_IMAGES_SOURCE)" | \
            tar -xzf - -C "$(dirname $APEX_IMAGES_DEST)"

        # Rename if source and dest basenames differ
        local src_basename=$(basename "$APEX_IMAGES_SOURCE")
        local dest_basename=$(basename "$APEX_IMAGES_DEST")
        if [[ "$src_basename" != "$dest_basename" ]]; then
            local extracted_path="$(dirname $APEX_IMAGES_DEST)/$src_basename"
            if [[ -d "$extracted_path" ]]; then
                rm -rf "$APEX_IMAGES_DEST" 2>/dev/null || true
                mv "$extracted_path" "$APEX_IMAGES_DEST"
            fi
        fi
    fi
}

# Copy with retries
attempt=1
while [[ $attempt -le $MAX_RETRIES ]]; do
    log_info "Copy attempt $attempt/$MAX_RETRIES..."
    if copy_images; then
        log_success "Copy completed successfully"
        break
    fi
    log_warn "Copy attempt $attempt failed"
    if [[ $attempt -lt $MAX_RETRIES ]]; then
        log_info "Waiting ${RETRY_DELAY}s before retry..."
        sleep $RETRY_DELAY
    fi
    ((attempt++))
done

if [[ $attempt -gt $MAX_RETRIES ]]; then
    log_error "Failed to copy APEX images after $MAX_RETRIES attempts"
    exit 1
fi

# Set permissions for ORDS/Tomcat
log_info "Setting permissions..."
if id ords &>/dev/null; then
    chown -R ords:ords "$APEX_IMAGES_DEST"
elif id tomcat &>/dev/null; then
    chown -R tomcat:tomcat "$APEX_IMAGES_DEST"
else
    log_warn "Neither ords nor tomcat user found, keeping current ownership"
fi
chmod -R 755 "$APEX_IMAGES_DEST"

# Verify
FILE_COUNT=$(find "$APEX_IMAGES_DEST" -type f | wc -l)
DEST_SIZE=$(du -sh "$APEX_IMAGES_DEST" | cut -f1)

if [[ $FILE_COUNT -eq 0 ]]; then
    log_error "No files copied! Destination is empty."
    exit 1
fi

log_success "APEX static files copied successfully!"
log_info "  Files copied: $FILE_COUNT"
log_info "  Total size: $DEST_SIZE"
log_info "  Location: $APEX_IMAGES_DEST"
