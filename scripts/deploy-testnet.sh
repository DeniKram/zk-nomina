#!/usr/bin/env bash
# Builds the contract and deploys it to Stellar testnet (deploy only).
# For the full scenario with payments and a verified proof use: npm run testnet:e2e
#
# Usage:
#   ./scripts/deploy-testnet.sh                 # token = native XLM (SAC)
#   TOKEN=C... ./scripts/deploy-testnet.sh      # any SEP-41 token, e.g. testnet USDC SAC
#   PERIOD_SECS=60 ./scripts/deploy-testnet.sh  # demo "period" length (default 60s)
#
# Requires: stellar CLI (v30+), rust target wasm32v1-none.
set -euo pipefail
cd "$(dirname "$0")/.."

NETWORK=testnet
ADMIN=${ADMIN:-nomina-admin}
PERIOD_SECS=${PERIOD_SECS:-60}
VK_FILE=artifacts/vk.soroban.json   # PINNED (artifacts/manifest.json) — never regenerated
node scripts/fetch-artifacts.mjs --verify

if ! stellar keys address "$ADMIN" >/dev/null 2>&1; then
  echo "==> Creating and funding identity $ADMIN"
  stellar keys generate "$ADMIN" --network "$NETWORK" --fund
fi

TOKEN=${TOKEN:-$(stellar contract id asset --asset native --network "$NETWORK")}
echo "==> Token: $TOKEN"

echo "==> Building wasm"
stellar contract build
WASM=target/wasm32v1-none/release/nomina.wasm
ls -l "$WASM"

echo "==> Deploying"
CONTRACT_ID=$(stellar contract deploy \
  --wasm "$WASM" \
  --source "$ADMIN" \
  --network "$NETWORK" \
  -- \
  --admin "$ADMIN" \
  --token "$TOKEN" \
  --period_secs "$PERIOD_SECS" \
  --vk-file-path "$VK_FILE" \
  --open_payers "${OPEN_PAYERS:-false}")

mkdir -p deployments
cat > deployments/testnet.json <<EOF
{
  "network": "$NETWORK",
  "contract_id": "$CONTRACT_ID",
  "token": "$TOKEN",
  "admin": "$(stellar keys address "$ADMIN")",
  "period_secs": $PERIOD_SECS,
  "deployed_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
echo "==> Deployed: $CONTRACT_ID"
echo "    https://stellar.expert/explorer/testnet/contract/$CONTRACT_ID"
echo "    saved to deployments/testnet.json"
