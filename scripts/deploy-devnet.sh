#!/usr/bin/env bash
# Build, deploy (or upgrade) the Backstop program on devnet, then run the idempotent init.
# Safe to re-run. Requires: solana + anchor CLIs, pnpm, and the keys in $KEYS_DIR.
# Devnet only: refuses any RPC URL that looks like mainnet.
set -euo pipefail
cd "$(dirname "$0")/.."

KEYS_DIR="${KEYS_DIR:-/mnt/project-files/backstop/keys}"
RPC_URL="${RPC_URL:-https://api.devnet.solana.com}"
PROGRAM_KEYPAIR="$KEYS_DIR/backstop-devnet.json"
DEPLOYER="$KEYS_DIR/deployer-devnet.json"
case "$RPC_URL" in *mainnet*) echo "refusing: RPC_URL looks like mainnet" >&2; exit 1;; esac

PROGRAM_ID="$(solana address -k "$PROGRAM_KEYPAIR")"
echo "program id: $PROGRAM_ID"
echo "deployer:   $(solana address -k "$DEPLOYER") ($(solana balance "$(solana address -k "$DEPLOYER")" -u "$RPC_URL"))"

# Build with the real program key so declare_id! matches. Never leave a copy of the key in target/.
mkdir -p target/deploy
cp "$PROGRAM_KEYPAIR" target/deploy/backstop-keypair.json
anchor build
rm -f target/deploy/backstop-keypair.json

# Keep the committed IDL in sync (the sdk test fails if it is stale).
if ! diff -q target/idl/backstop.json packages/sdk/src/idl/backstop.json >/dev/null; then
  echo "WARNING: target/idl/backstop.json differs from packages/sdk/src/idl/backstop.json" >&2
fi

# First deploy and upgrade are the same command: with the program keypair it deploys if the
# program is absent and upgrades in place if present (the deployer stays the upgrade authority).
OUT="$(solana program deploy target/deploy/backstop.so \
  --program-id "$PROGRAM_KEYPAIR" \
  --keypair "$DEPLOYER" \
  --url "$RPC_URL" \
  --use-rpc --max-sign-attempts 20 2>&1 | tee /dev/stderr)"
DEPLOY_SIGNATURE="$(echo "$OUT" | sed -n 's/^Signature: //p' | tail -1)"
export DEPLOY_SIGNATURE

pnpm install --frozen-lockfile
pnpm --filter @backstop/scripts exec tsx init-devnet.ts
