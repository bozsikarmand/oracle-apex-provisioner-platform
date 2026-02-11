#!/bin/bash
#
# APEX Provisioner — Phase 2 E2E Test Plan
# Run these steps sequentially after Oracle VM is ready
#
set -euo pipefail

API_URL="http://localhost:3001"

# ============================================
# 1. Infrastructure — Postgres + Redis
# ============================================

# Postgres (if not already running)
podman run -d --name apex-pg -p 5432:5432 \
  -e POSTGRES_PASSWORD=devpass \
  -e POSTGRES_DB=apex_provisioner \
  postgres:16

# Redis
podman run -d --name apex-redis -p 6379:6379 redis:7

# ============================================
# 2. Prisma migration
# ============================================

cd /var/home/abozsik/Projects/apex-provisioner-platform/apps/api
DATABASE_URL="postgresql://postgres:devpass@localhost:5432/apex_provisioner" \
  npx prisma migrate deploy

# ============================================
# 3. Oracle Free 23ai VM on Proxmox
# ============================================

# Option A: Terraform (existing modules)
#   cd infrastructure/services/oracle-apex/dedicated/terraform
#   tofu apply

# Option B: Manual
#   - Create OL9 VM on Proxmox (min 40G disk, 4 vCPU, 8G RAM)
#   - SSH in and run:
#     infrastructure/services/oracle-apex/dedicated/terraform/modules/provisioner-db/scripts/install-oracle.sh
#     infrastructure/services/oracle-apex/dedicated/terraform/modules/provisioner-db/scripts/install-apex.sh
#     infrastructure/services/oracle-apex/dedicated/terraform/modules/provisioner-db/scripts/install-ords.sh

# Note the Oracle VM IP for ORACLE_IP below
ORACLE_IP="192.168.100.XX"  # <-- fill in

# ============================================
# 4. Build & Start API
# ============================================

cd /var/home/abozsik/Projects/apex-provisioner-platform
source ~/.nvm/nvm.sh
~/.var/app/com.visualstudio.code/data/pnpm/.tools/pnpm/9.15.0/bin/pnpm build

# .env for API (apps/api/.env):
cat > apps/api/.env << EOF
DATABASE_URL=postgresql://postgres:devpass@localhost:5432/apex_provisioner
REDIS_URL=redis://localhost:6379
API_PORT=3001
JWT_SECRET=$(openssl rand -hex 32)
CORS_ORIGIN=http://localhost:3000
SECRET_PROVIDER=openbao
OPENBAO_ADDR=https://vault.armands.dev
EOF

# Start API
cd apps/api && node dist/index.js &
API_PID=$!

# Start Web (dev mode)
cd ../web && npx vite &
WEB_PID=$!

echo "API PID: $API_PID, Web PID: $WEB_PID"

# ============================================
# 5. Admin setup
# ============================================

# Register admin (first user = ADMIN role)
curl -s -X POST "$API_URL/api/auth/register" \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@armands.dev","password":"AdminPass123!","name":"Admin"}' | jq .

# Login as admin
ADMIN_TOKEN=$(curl -s -X POST "$API_URL/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@armands.dev","password":"AdminPass123!"}' | jq -r '.token')
echo "Admin token: $ADMIN_TOKEN"

# ============================================
# 6. Register shared database
# ============================================

DB_RESPONSE=$(curl -s -X POST "$API_URL/api/shared-databases" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d "{
    \"name\": \"oracle-free-23ai\",
    \"hostname\": \"$ORACLE_IP\",
    \"port\": 1521,
    \"serviceName\": \"FREEPDB1\",
    \"sysPassword\": \"CHANGE_ME\",
    \"ordsBaseUrl\": \"http://$ORACLE_IP:8080/ords\",
    \"maxWorkspaces\": 50
  }")
echo "$DB_RESPONSE" | jq .

DB_ID=$(echo "$DB_RESPONSE" | jq -r '.id')
echo "Shared DB ID: $DB_ID"

# Validate connection
curl -s -X POST "$API_URL/api/shared-databases/$DB_ID/validate" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq .

# Check capacity
curl -s "$API_URL/api/shared-databases/$DB_ID/capacity" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq .

# ============================================
# 7. Register test user
# ============================================

curl -s -X POST "$API_URL/api/auth/register" \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@test.com","password":"TestPass123!","name":"Test User"}' | jq .

USER_TOKEN=$(curl -s -X POST "$API_URL/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@test.com","password":"TestPass123!"}' | jq -r '.token')
echo "User token: $USER_TOKEN"

# ============================================
# 8. Workspace request (LITE)
# ============================================

REQ_RESPONSE=$(curl -s -X POST "$API_URL/api/workspace-requests" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"workspaceName":"TESTLITE","plan":"LITE"}')
echo "$REQ_RESPONSE" | jq .

REQ_ID=$(echo "$REQ_RESPONSE" | jq -r '.id')
echo "Request ID: $REQ_ID"

# Verify user can see their request
curl -s "$API_URL/api/workspace-requests" \
  -H "Authorization: Bearer $USER_TOKEN" | jq .

# Admin sees all requests
curl -s "$API_URL/api/workspace-requests?status=PENDING" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq .

# ============================================
# 9. Admin approves request
# ============================================

APPROVE_RESPONSE=$(curl -s -X POST "$API_URL/api/workspace-requests/$REQ_ID/review" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"action":"APPROVE"}')
echo "$APPROVE_RESPONSE" | jq .

JOB_ID=$(echo "$APPROVE_RESPONSE" | jq -r '.job.id')
echo "Job ID: $JOB_ID"

# ============================================
# 10. Monitor provisioning job
# ============================================

echo "Waiting for provisioning..."
for i in $(seq 1 30); do
  STATUS=$(curl -s "$API_URL/api/jobs/$JOB_ID" \
    -H "Authorization: Bearer $ADMIN_TOKEN" | jq -r '.status')
  echo "  [$i] Job status: $STATUS"
  if [[ "$STATUS" == "COMPLETED" || "$STATUS" == "FAILED" ]]; then
    break
  fi
  sleep 5
done

# Get job logs
curl -s "$API_URL/api/jobs/$JOB_ID" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.logs'

# ============================================
# 11. Verify workspace
# ============================================

# User's workspaces
curl -s "$API_URL/api/workspaces" \
  -H "Authorization: Bearer $USER_TOKEN" | jq .

# Access URL
WS_ID=$(curl -s "$API_URL/api/workspaces" \
  -H "Authorization: Bearer $USER_TOKEN" | jq -r '.[0].id')

curl -s "$API_URL/api/workspaces/$WS_ID/access" \
  -H "Authorization: Bearer $USER_TOKEN" | jq .

# ============================================
# 12. Verify in Oracle
# ============================================

echo "
-- SSH tunnel for Oracle:
-- ssh -L 1521:$ORACLE_IP:1521 root@192.168.1.156 -N

-- sqlplus / as sysdba
-- ALTER SESSION SET CONTAINER = FREEPDB1;
-- SELECT workspace FROM apex_workspaces WHERE workspace = 'TESTLITE';
-- SELECT username FROM dba_users WHERE username = 'TESTLITE';
"

echo "
-- ORDS access:
-- http://$ORACLE_IP:8080/ords/f?p=TESTLITE
"

# ============================================
# 13. (Optional) FULL plan test
# ============================================

REQ2_RESPONSE=$(curl -s -X POST "$API_URL/api/workspace-requests" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"workspaceName":"TESTFULL","plan":"FULL"}')
REQ2_ID=$(echo "$REQ2_RESPONSE" | jq -r '.id')

APPROVE2=$(curl -s -X POST "$API_URL/api/workspace-requests/$REQ2_ID/review" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"action":"APPROVE"}')
JOB2_ID=$(echo "$APPROVE2" | jq -r '.job.id')

echo "FULL plan job: $JOB2_ID — monitor with:"
echo "  curl -s $API_URL/api/jobs/$JOB2_ID -H 'Authorization: Bearer $ADMIN_TOKEN' | jq '.status'"

echo "
-- Verify FULL plan in Oracle:
-- SELECT username FROM dba_users WHERE username LIKE 'TESTFULL%';
-- Should show: TESTFULL, TESTFULL_LIB, TESTFULL_LIB_LOG
-- SELECT table_name FROM all_tables WHERE owner = 'TESTFULL_LIB' ORDER BY table_name;
-- Should show 11 tables (lib_users, lib_applications, etc.)
"

# ============================================
# 14. (Optional) Subdomain test
# ============================================

curl -s -X PATCH "$API_URL/api/workspaces/$WS_ID/subdomain" \
  -H "Authorization: Bearer $USER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"subdomain":"testapp"}' | jq .

# Traefik config should now include the subdomain
curl -s "$API_URL/api/traefik/config" | jq .

# ============================================
# 15. (Optional) Destroy workspace
# ============================================

# curl -s -X DELETE "$API_URL/api/workspaces/$WS_ID" \
#   -H "Authorization: Bearer $USER_TOKEN" | jq .

# ============================================
# 16. Audit log check
# ============================================

curl -s "$API_URL/api/audit?resource=workspace" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.logs[] | {action, resource, resourceId, createdAt}'

curl -s "$API_URL/api/audit?resource=shared_database" \
  -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.logs[] | {action, resource, resourceId, createdAt}'

# ============================================
# Cleanup
# ============================================

# kill $API_PID $WEB_PID
# podman stop apex-pg apex-redis && podman rm apex-pg apex-redis
