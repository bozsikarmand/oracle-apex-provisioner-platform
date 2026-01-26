#!/bin/bash
# Deploy APEX Provisioner Platform
# Fetches secrets from Infisical and runs Terraform

set -e

# Force insecure mode for Proxmox provider (skip SSL verification)
export PROXMOX_VE_INSECURE=true

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${GREEN}=== APEX Provisioner Platform Deployment ===${NC}"
echo ""

# Infisical configuration
INFISICAL_URL="${INFISICAL_URL:-http://localhost:8090}"

# Start SSH tunnel to Infisical if not already running
if ! curl -s "$INFISICAL_URL/api/status" > /dev/null 2>&1; then
    echo -e "${YELLOW}Starting SSH tunnel to Infisical...${NC}"
    ssh -f -N -L 8090:192.168.100.12:8080 -i ~/.ssh/terraform-deploy root@192.168.1.156 2>/dev/null || true
    sleep 2
fi

# Check if we can reach Infisical
if ! curl -s "$INFISICAL_URL/api/status" > /dev/null 2>&1; then
    echo -e "${YELLOW}Warning: Cannot reach Infisical at $INFISICAL_URL${NC}"
    echo "Make sure SSH tunnel is active:"
    echo "  ssh -L 8090:192.168.100.12:8080 -i ~/.ssh/terraform-deploy root@192.168.1.156"
    echo ""
fi

# Function to list projects and get ID by name
get_project_id() {
    local project_name="$1"
    curl -s -H "Authorization: Bearer $INFISICAL_TOKEN" \
        "$INFISICAL_URL/api/v1/workspace" \
        2>/dev/null | jq -r ".workspaces[] | select(.name == \"$project_name\") | .id" 2>/dev/null
}

# Function to get secret from Infisical
get_secret() {
    local project_id="$1"
    local secret_name="$2"
    local env="${3:-prod}"

    if [ -z "$INFISICAL_TOKEN" ] || [ -z "$project_id" ]; then
        echo ""
        return
    fi

    curl -s -H "Authorization: Bearer $INFISICAL_TOKEN" \
        "$INFISICAL_URL/api/v3/secrets/raw/${secret_name}?workspaceId=${project_id}&environment=${env}&secretPath=/" \
        2>/dev/null | jq -r '.secret.secretValue // empty' 2>/dev/null
}

# Try to get Infisical token if credentials are set
if [ -n "$INFISICAL_CLIENT_ID" ] && [ -n "$INFISICAL_CLIENT_SECRET" ]; then
    echo -e "${GREEN}Authenticating with Infisical...${NC}"
    INFISICAL_TOKEN=$(curl -s -X POST "$INFISICAL_URL/api/v1/auth/universal-auth/login" \
        -H "Content-Type: application/json" \
        -d "{\"clientId\":\"$INFISICAL_CLIENT_ID\",\"clientSecret\":\"$INFISICAL_CLIENT_SECRET\"}" \
        | jq -r '.accessToken // empty')

    if [ -n "$INFISICAL_TOKEN" ]; then
        echo -e "${GREEN}✓ Authenticated with Infisical${NC}"
        echo ""

        # Get project IDs
        echo "Finding project IDs..."
        HOMELAB_CORE_ID=$(get_project_id "homelab-core")
        APEX_PLATFORM_ID=$(get_project_id "apex-provisioner-platform")

        if [ -z "$HOMELAB_CORE_ID" ]; then
            echo -e "${YELLOW}Warning: homelab-core project not found${NC}"
        else
            echo -e "  ${GREEN}✓${NC} homelab-core: $HOMELAB_CORE_ID"
        fi

        if [ -z "$APEX_PLATFORM_ID" ]; then
            echo -e "${YELLOW}Warning: apex-provisioner-platform project not found${NC}"
        else
            echo -e "  ${GREEN}✓${NC} apex-provisioner-platform: $APEX_PLATFORM_ID"
        fi
        echo ""

        # Fetch secrets from homelab-core
        if [ -n "$HOMELAB_CORE_ID" ]; then
            echo "Fetching secrets from homelab-core..."

            PROXMOX_TOKEN=$(get_secret "$HOMELAB_CORE_ID" "proxmox-api-token")
            if [ -n "$PROXMOX_TOKEN" ]; then
                export TF_VAR_proxmox_api_token="$PROXMOX_TOKEN"
                echo -e "  ${GREEN}✓${NC} proxmox-api-token"
            fi

            CF_TUNNEL=$(get_secret "$HOMELAB_CORE_ID" "cloudflare-tunnel-token")
            if [ -n "$CF_TUNNEL" ]; then
                export TF_VAR_cloudflare_tunnel_token="$CF_TUNNEL"
                echo -e "  ${GREEN}✓${NC} cloudflare-tunnel-token"
            fi
        fi

        # Fetch secrets from apex-provisioner-platform
        if [ -n "$APEX_PLATFORM_ID" ]; then
            echo "Fetching secrets from apex-provisioner-platform..."

            DB_PASS=$(get_secret "$APEX_PLATFORM_ID" "db-password")
            if [ -n "$DB_PASS" ]; then
                export TF_VAR_db_password="$DB_PASS"
                echo -e "  ${GREEN}✓${NC} db-password"
            fi

            REDIS_PASS=$(get_secret "$APEX_PLATFORM_ID" "redis-password")
            if [ -n "$REDIS_PASS" ]; then
                export TF_VAR_redis_password="$REDIS_PASS"
                echo -e "  ${GREEN}✓${NC} redis-password"
            else
                export TF_VAR_redis_password=""
            fi

            echo "  Fetching git-deploy-key..."
            DEPLOY_KEY_RAW=$(curl -s -H "Authorization: Bearer $INFISICAL_TOKEN" \
                "$INFISICAL_URL/api/v3/secrets/raw/git-deploy-key?workspaceId=${APEX_PLATFORM_ID}&environment=prod&secretPath=/")

            # Check if we got an error
            if echo "$DEPLOY_KEY_RAW" | jq -e '.error' > /dev/null 2>&1; then
                echo -e "  ${RED}Error from Infisical:${NC}"
                echo "$DEPLOY_KEY_RAW" | jq '.error, .message' 2>/dev/null
            fi

            DEPLOY_KEY_VALUE=$(echo "$DEPLOY_KEY_RAW" | jq -r '.secret.secretValue // empty' 2>/dev/null)

            # Check if it's base64 encoded (starts with typical base64 chars, not "-----BEGIN")
            if [[ "$DEPLOY_KEY_VALUE" =~ ^[A-Za-z0-9+/] ]] && [[ ! "$DEPLOY_KEY_VALUE" =~ ^-----BEGIN ]]; then
                # Pass base64 directly to Terraform (avoids shell corruption of multiline content)
                export TF_VAR_git_deploy_key_base64="$DEPLOY_KEY_VALUE"
                # Verify the decoded key looks valid
                DECODED_LEN=$(echo "$DEPLOY_KEY_VALUE" | base64 -d 2>/dev/null | wc -c)
                DECODED_HASH=$(echo "$DEPLOY_KEY_VALUE" | base64 -d 2>/dev/null | sha256sum | cut -d' ' -f1)
                echo -e "  ${GREEN}✓${NC} git-deploy-key (base64, decodes to $DECODED_LEN bytes)"
                echo "  Key hash: $DECODED_HASH"
            elif [ -n "$DEPLOY_KEY_VALUE" ]; then
                # Raw key provided - encode it as base64 for safe transport
                export TF_VAR_git_deploy_key_base64=$(printf '%s' "$DEPLOY_KEY_VALUE" | base64 -w 0)
                echo -e "  ${GREEN}✓${NC} git-deploy-key (encoded to base64)"
            else
                echo -e "  ${YELLOW}⚠${NC} git-deploy-key not found"
                echo "      Store as base64: cat key | base64 -w 0"
            fi

            # Pass Infisical credentials for runtime
            export TF_VAR_infisical_client_id="$INFISICAL_CLIENT_ID"
            export TF_VAR_infisical_client_secret="$INFISICAL_CLIENT_SECRET"
            echo -e "  ${GREEN}✓${NC} infisical-credentials (for runtime)"
        fi
    else
        echo -e "${RED}Failed to authenticate with Infisical${NC}"
    fi
else
    echo -e "${YELLOW}No Infisical credentials set${NC}"
    echo "Set INFISICAL_CLIENT_ID and INFISICAL_CLIENT_SECRET environment variables"
fi

echo ""

# Check required variables
MISSING=""
[ -z "$TF_VAR_proxmox_api_token" ] && MISSING="$MISSING proxmox_api_token"
[ -z "$TF_VAR_db_password" ] && MISSING="$MISSING db_password"

if [ -n "$MISSING" ]; then
    echo -e "${RED}Error: Missing required secrets:$MISSING${NC}"
    echo ""
    echo "Set them manually:"
    echo "  export TF_VAR_proxmox_api_token='user@pam!token=secret'"
    echo "  export TF_VAR_db_password='your-db-password'"
    echo ""
    echo "Or configure Infisical:"
    echo "  export INFISICAL_CLIENT_ID='...'"
    echo "  export INFISICAL_CLIENT_SECRET='...'"
    exit 1
fi

echo -e "${GREEN}All required secrets available${NC}"
echo ""

# Show configuration summary
echo "Configuration:"
echo "  VM Name:    apex-provisioner"
echo "  VM ID:      115"
echo "  IP Address: 192.168.100.15"
echo "  Proxmox:    192.168.1.156"
if [ -n "$TF_VAR_cloudflare_tunnel_token" ]; then
    echo "  Cloudflare: Tunnel configured ✓"
fi
echo ""

# Detect terraform or tofu
if command -v tofu &> /dev/null; then
    TF_CMD="tofu"
elif command -v terraform &> /dev/null; then
    TF_CMD="terraform"
else
    echo -e "${RED}Error: Neither tofu nor terraform found${NC}"
    exit 1
fi

# Initialize
echo -e "${GREEN}Initializing with $TF_CMD...${NC}"
$TF_CMD init

# Plan
echo ""
echo -e "${YELLOW}$TF_CMD Plan:${NC}"
$TF_CMD plan -out=tfplan

echo ""
read -p "Apply this plan? [y/N] " -n 1 -r
echo ""

if [[ $REPLY =~ ^[Yy]$ ]]; then
    $TF_CMD apply tfplan
    echo ""
    echo -e "${GREEN}=== Deployment Complete ===${NC}"
    echo ""
    $TF_CMD output
    echo ""
    echo -e "${GREEN}Next steps:${NC}"
    echo "1. Access the platform at http://192.168.100.15"
    echo "2. Or via Cloudflare tunnel at https://apex.armands.dev (if configured)"
    echo "3. SSH: ssh -J root@192.168.1.156 deploy@192.168.100.15"
else
    echo "Cancelled."
    rm -f tfplan
fi
