#!/bin/bash
# Deploy one release to one host over Tailscale ssh, wait for health, roll back on that host if it does not get healthy.
# usage: deploy-host.sh HOST PEER_HOST ENV KEEPER_SHA INDEXER_SHA
# Secrets come from the CALLER's environment (GitHub Environment secrets) and go over ssh stdin to the host's percolator-put-secret
# helper: never on a command line, never in a log. Unset ones are left as they are on the host.
set -euo pipefail
HOST=${1:?}; PEER=${2:?}; ENV=${3:?}; KSHA=${4:?}; ISHA=${5:?}
[[ $ENV =~ ^(devnet|mainnet)$ ]] || { echo "bad env"; exit 2; }
[[ $KSHA =~ ^[0-9a-f]{40}$ && $ISHA =~ ^[0-9a-f]{40}$ ]] || { echo "image tags must be full git SHAs"; exit 2; }
HERE=$(cd "$(dirname "$0")/.." && pwd)
SSH="ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new deploy@$HOST"
say() { echo "$(date -u +%T) [$HOST] $*"; }
put() { # put SERVICE NAME VAR
  local v="${!3:-}"; [ -z "$v" ] && return 0
  printf '%s' "$v" | $SSH sudo /usr/local/sbin/percolator-put-secret "$1" "$2" && say "secret $1/$2 updated"
}
say "deploy $ENV keeper=$KSHA indexer=$ISHA"
$SSH "mkdir -p /opt/percolator/env /opt/percolator/manifest"
scp -q -o BatchMode=yes "$HERE/hosts/compose.yml" "$HERE/hosts/litestream.yml" deploy@"$HOST":/opt/percolator/
scp -q -o BatchMode=yes "$HERE/hosts/env/$ENV.env" deploy@"$HOST":/opt/percolator/env/
scp -q -o BatchMode=yes "$HERE/hosts/manifest/$ENV/stack-manifest.public.json" deploy@"$HOST":/opt/percolator/manifest/
put keeper keeper-keypair.json KEEPER_KEYPAIR_JSON; put keeper rpc-primary.url RPC_PRIMARY_URL; put keeper lease.secret LEASE_SECRET; put keeper rpc-fallback.url RPC_FALLBACK_URL
put pusher pusher-keypair.json PUSHER_KEYPAIR_JSON; put pusher rpc-primary.url RPC_PRIMARY_URL; put pusher hermes.key HERMES_KEY
put indexer rpc-primary.url RPC_PRIMARY_URL
put litestream peer_ed25519 LITESTREAM_PEER_KEY
put cloudflared cf-tunnel.token CF_TUNNEL_TOKEN
# release bookkeeping: release.env is what compose reads; releases.log is the history rollback uses
$SSH bash -s -- "$ENV" "$KSHA" "$ISHA" "$PEER" "${GITHUB_RUN_ID:-manual}" <<'REMOTE'
set -euo pipefail
cd /opt/percolator; . /etc/percolator/host.env
[ -f release.env ] && cp release.env release.prev.env
printf 'PERC_ENV=%s\nKEEPER_SHA=%s\nINDEXER_SHA=%s\nPEER_HOST=%s\nHOST_NAME=%s\n' "$1" "$2" "$3" "$4" "$HOST_NAME" > release.env
echo "$(date -u +%FT%TZ) env=$1 keeper=$2 indexer=$3 run=$5" >> releases.log
docker compose --env-file release.env -f compose.yml pull -q
docker compose --env-file release.env -f compose.yml up -d --remove-orphans
REMOTE
healthy() { $SSH 'for p in 8080 8081 8791; do curl -fsS -m 5 -o /dev/null http://127.0.0.1:$p/health || exit 1; done'; }
for i in $(seq 1 60); do if healthy; then say "healthy after $((i*5)) s"; $SSH "cd /opt/percolator && docker compose --env-file release.env -f compose.yml ps --format '{{.Service}} {{.Image}} {{.Status}}'"; exit 0; fi; sleep 5; done
say "NOT healthy after 300 s: rolling this host back"
$SSH 'cd /opt/percolator && [ -f release.prev.env ] && cp release.prev.env release.env && echo "$(date -u +%FT%TZ) ROLLBACK to $(grep KEEPER_SHA release.env)" >> releases.log && docker compose --env-file release.env -f compose.yml up -d --remove-orphans'
exit 1
