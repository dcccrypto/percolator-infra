#!/bin/bash
# Deploy a keeper host on Fly.io (platforms/fly/keeper.toml) with an exact image SHA. Rollback = run again with the previous SHA (fly releases).
# usage: FLY_API_TOKEN=... deploy-fly.sh APP ENV KEEPER_SHA [REGION]     secrets from the caller's env (same names as deploy-host.sh)
# UNTESTED until a Fly account exists.
set -euo pipefail
APP=${1:?}; ENV=${2:?}; KSHA=${3:?}; REGION=${4:-fra}
[[ $KSHA =~ ^[0-9a-f]{40}$ ]] || { echo "full git SHA required"; exit 2; }
HERE=$(cd "$(dirname "$0")/.." && pwd); CFG=$(mktemp); trap 'rm -f "$CFG"' EXIT
sed -e "s/^app = .*/app = \"$APP\"/" -e "s/^primary_region = .*/primary_region = \"$REGION\"/" -e "s#devnet/keeper#$ENV/keeper#" -e "s#manifest/devnet/#manifest/$ENV/#" "$HERE/platforms/fly/keeper.toml" > "$CFG"
flyctl apps list --json | jq -e --arg a "$APP" '.[] | select(.Name == $a)' >/dev/null || flyctl apps create "$APP"
flyctl volumes list -a "$APP" --json | jq -e '.[] | select(.Name == "keeper_data")' >/dev/null || flyctl volumes create keeper_data -a "$APP" -r "$REGION" -s 1 -y
# secrets: base64 so [[files]] can mount them; staged, applied by the deploy (never echoed)
args=()
for pair in KEEPER_KEYPAIR_JSON LEASE_SECRET RPC_PRIMARY_URL PUSHER_KEYPAIR_JSON HERMES_KEY; do
  v="${!pair:-}"; [ -n "$v" ] && args+=("${pair}_B64=$(printf '%s' "$v" | base64 -w0 2>/dev/null || printf '%s' "$v" | base64)")
done
[ ${#args[@]} -gt 0 ] && printf '%s\n' "${args[@]}" | flyctl secrets import -a "$APP" --stage >/dev/null
flyctl deploy -a "$APP" -c "$CFG" --image "ghcr.io/dcccrypto/percolator-lean-keeper:$KSHA" --strategy rolling --wait-timeout 300 --ha=false
flyctl status -a "$APP"
