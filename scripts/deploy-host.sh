#!/bin/bash
# Deploy one release to one host over Tailscale ssh, wait for health, roll back on that host if it does not get healthy.
# usage: deploy-host.sh HOST PEER_HOST ENV KEEPER_SHA INDEXER_SHA
# Secrets come from the CALLER's environment (GitHub Environment secrets) and go over ssh stdin to the host's percolator-put-secret
# helper: never on a command line, never in a log. Unset ones are left as they are on the host.
# HOST=local: the same steps on THIS machine (no ssh/scp), used by the exercise workflow on a GitHub runner (docs/RUNBOOK.md "Exercises").
# Options (defaults = production behaviour):
#   DEPLOY_SKIP_PULL=1       do not `compose pull` (images were loaded locally)
#   DEPLOY_HEALTH_SECS=300   how long the new release has to get healthy before this host rolls back (also the wait after a rollback)
#   HEALTH_PORTS="8080 8081 8791"   ports that must answer /health (default adds the monitor 8090 when MONITOR_SHA is set)
#   MONITOR_SHA=<40 hex>     image tag of the monitor service (compose requires it); written to release.env when set
#   DEPLOY_OVERRIDE_DIR=dir  files of this dir (compose.override.yml, ...) are copied to /opt/percolator; compose then uses compose.override.yml too
set -euo pipefail
HOST=${1:?}; PEER=${2:?}; ENV=${3:?}; KSHA=${4:?}; ISHA=${5:?}
[[ $ENV =~ ^(devnet|mainnet)$ ]] || { echo "bad env"; exit 2; }
[[ $KSHA =~ ^[0-9a-f]{40}$ && $ISHA =~ ^[0-9a-f]{40}$ ]] || { echo "image tags must be full git SHAs"; exit 2; }
[[ -z ${MONITOR_SHA:-} || $MONITOR_SHA =~ ^[0-9a-f]{40}$ ]] || { echo "MONITOR_SHA must be a full git SHA"; exit 2; }
HERE=$(cd "$(dirname "$0")/.." && pwd)
SKIP_PULL=${DEPLOY_SKIP_PULL:-0}; HEALTH_SECS=${DEPLOY_HEALTH_SECS:-300}; PORTS=${HEALTH_PORTS:-8080 8081 8791${MONITOR_SHA:+ 8090}}
[[ $HEALTH_SECS =~ ^[0-9]+$ && $PORTS =~ ^[0-9]+( [0-9]+)*$ ]] || { echo "bad DEPLOY_HEALTH_SECS / HEALTH_PORTS"; exit 2; }
OVERRIDE_DIR=${DEPLOY_OVERRIDE_DIR:-}
if [ "$HOST" = local ]; then
  rsh() { env -u KEEPER_SHA -u INDEXER_SHA -u MONITOR_SHA -u PERC_ENV -u HOST_NAME -u PEER_HOST bash -c "$*"; }  # compose: an exported KEEPER_SHA would beat release.env
  copy() { cp "$@"; }   # copy SRC... DESTDIR
else
  rsh() { ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new "deploy@$HOST" "$@"; }
  copy() { local d=${*: -1}; scp -q -o BatchMode=yes "${@:1:$#-1}" "deploy@$HOST:$d"; }
fi
say() { echo "$(date -u +%T) [$HOST] $*"; }
put() { # put SERVICE NAME VAR
  local v="${!3:-}"; [ -z "$v" ] && return 0
  printf '%s' "$v" | rsh sudo /usr/local/sbin/percolator-put-secret "$1" "$2" && say "secret $1/$2 updated"
}
say "deploy $ENV keeper=$KSHA indexer=$ISHA monitor=${MONITOR_SHA:-unchanged}"
rsh "mkdir -p /opt/percolator/env /opt/percolator/manifest"
copy "$HERE/hosts/compose.yml" "$HERE/hosts/litestream.yml" /opt/percolator/
copy "$HERE/hosts/env/$ENV.env" /opt/percolator/env/
copy "$HERE/hosts/manifest/$ENV/stack-manifest.public.json" /opt/percolator/manifest/
if [ -n "$OVERRIDE_DIR" ]; then copy "$OVERRIDE_DIR"/* /opt/percolator/; fi
put keeper keeper-keypair.json KEEPER_KEYPAIR_JSON; put keeper rpc-primary.url RPC_PRIMARY_URL; put keeper lease.secret LEASE_SECRET; put keeper rpc-fallback.url RPC_FALLBACK_URL
put pusher pusher-keypair.json PUSHER_KEYPAIR_JSON; put pusher rpc-primary.url RPC_PRIMARY_URL; put pusher hermes.key HERMES_KEY
put indexer rpc-primary.url RPC_PRIMARY_URL
put monitor rpc-primary.url RPC_PRIMARY_URL; put monitor alert-webhook.url ALERT_WEBHOOK_URL
put litestream peer_ed25519 LITESTREAM_PEER_KEY
put cloudflared cf-tunnel.token CF_TUNNEL_TOKEN
# release bookkeeping: release.env is what compose reads; releases.log is the history rollback uses
rsh bash -s -- "$ENV" "$KSHA" "$ISHA" "$PEER" "${GITHUB_RUN_ID:-manual}" "$SKIP_PULL" "${MONITOR_SHA:-}" <<'REMOTE'
set -euo pipefail
cd /opt/percolator; . /etc/percolator/host.env
[ -f release.env ] && cp release.env release.prev.env
printf 'PERC_ENV=%s\nKEEPER_SHA=%s\nINDEXER_SHA=%s\nPEER_HOST=%s\nHOST_NAME=%s\n' "$1" "$2" "$3" "$4" "$HOST_NAME" > release.env
[ -z "$7" ] || echo "MONITOR_SHA=$7" >> release.env
echo "$(date -u +%FT%TZ) env=$1 keeper=$2 indexer=$3 run=$5" >> releases.log
DC=(docker compose --env-file release.env -f compose.yml); [ -f compose.override.yml ] && DC+=(-f compose.override.yml)
[ "$6" = 1 ] || "${DC[@]}" pull -q
"${DC[@]}" up -d --remove-orphans
REMOTE
healthy() { rsh "for p in $PORTS; do curl -fsS -m 5 -o /dev/null http://127.0.0.1:\$p/health || exit 1; done"; }
wait_healthy() { # prints seconds taken, returns 0 when healthy within HEALTH_SECS
  local t0=$SECONDS
  while :; do
    if healthy; then echo $((SECONDS - t0)); return 0; fi
    [ $((SECONDS - t0)) -ge "$HEALTH_SECS" ] && return 1
    sleep 5
  done
}
DCS="docker compose --env-file release.env -f compose.yml${OVERRIDE_DIR:+ -f compose.override.yml}"
if secs=$(wait_healthy); then say "healthy after $secs s"; rsh "cd /opt/percolator && $DCS ps --format '{{.Service}} {{.Image}} {{.Status}}'"; exit 0; fi
say "NOT healthy after $HEALTH_SECS s: rolling this host back"
rsh "cd /opt/percolator && $DCS ps --format '{{.Service}} {{.Image}} {{.Status}}'" || true
rsh "cd /opt/percolator && [ -f release.prev.env ] && cp release.prev.env release.env && echo \"\$(date -u +%FT%TZ) ROLLBACK to \$(grep KEEPER_SHA release.env)\" >> releases.log && $DCS up -d --remove-orphans" \
  || { say "ROLLBACK impossible (no previous release)"; exit 1; }
if secs=$(wait_healthy); then say "rollback healthy after $secs s"; else say "rollback NOT healthy after $HEALTH_SECS s"; fi
exit 1
