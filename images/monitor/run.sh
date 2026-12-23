#!/bin/sh
# one monitor pass every MONITOR_INTERVAL_S (the Mac ran it from launchd StartInterval 60); results appended to /data/passes.jsonl.
# Keeper health: KEEPER_HEALTH_FILES (comma list, e.g. the keeper volume mounted read-only) and/or the keeper's HTTP health via the indexer/alert path.
set -u
set +x
# Sentry: the DSN is a file (SENTRY_DSN_FILE, default /run/secrets/sentry-dsn when it exists); obs.mjs reads it in-process, it is never put in the environment. A DSN given as an env value is dropped.
# Only health.mjs (long-lived) and check.mjs (one process per pass) report. A check pass reports CRASHES only (OBS_GLOBAL_MAX=0 drops its console.error lines: the monitor's own
# findings go to its alert sinks, and a fresh process per pass would send one Sentry event per minute through a persistent outage); a "started" event is sent by health.mjs only.
SECRETS_DIR=${SECRETS_DIR:-/run/secrets}
unset SENTRY_DSN SENTRY_AUTH_TOKEN
if [ -z "${SENTRY_DSN_FILE:-}" ] && [ -r "$SECRETS_DIR/sentry-dsn" ]; then SENTRY_DSN_FILE="$SECRETS_DIR/sentry-dsn"; export SENTRY_DSN_FILE; fi
if [ -n "${SENTRY_DSN_FILE:-}" ]; then
  [ -r "$SENTRY_DSN_FILE" ] || { echo "entry: SENTRY_DSN_FILE is not readable" >&2; exit 2; }
  OBS_COMPONENT=${OBS_COMPONENT:-monitor}; OBS_ENV=${OBS_ENV:-$MONITOR_CLUSTER}; OBS_ENTRY_MATCH=${OBS_ENTRY_MATCH:-'(health|check)\.mjs$'}; export OBS_COMPONENT OBS_ENV OBS_ENTRY_MATCH
  NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import file:///app/obs.mjs"; export NODE_OPTIONS
fi
node /app/health.mjs & HP=$!
trap 'kill $HP 2>/dev/null; exit 0' TERM INT
while :; do
  set -- --manifest "$MONITOR_MANIFEST" --once --format json --alerts --cluster "$MONITOR_CLUSTER" --state-file /data/state.json --heartbeat-file /data/heartbeat.json --deep-every "$MONITOR_DEEP_EVERY"
  [ -n "${MONITOR_INDEXER_URL:-}" ] && set -- "$@" --indexer "$MONITOR_INDEXER_URL"
  [ -n "${MONITOR_CHECKS:-}" ] && set -- "$@" --checks "$MONITOR_CHECKS"   # a second container runs conservation on its own, slower cycle
  for f in $(echo "${KEEPER_HEALTH_FILES:-}" | tr ',' ' '); do set -- "$@" --keeper-health-file "$f"; done
  out=$(OBS_START_MARKER=0 OBS_GLOBAL_MAX=0 node /app/ops/monitor/check.mjs "$@" 2>/data/last.err); rc=$?
  printf '{"at":"%s","rc":%s,"result":%s}\n' "$(date -u +%FT%TZ)" "$rc" "$(printf '%s' "$out" | tail -c 200000 | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.stringify(JSON.parse(s)))}catch{process.stdout.write(JSON.stringify({unparsed:s.slice(-2000)}))}})')" >> /data/passes.jsonl
  [ "$(wc -c < /data/passes.jsonl)" -gt 50000000 ] && mv -f /data/passes.jsonl /data/passes.jsonl.1
  kill -0 $HP 2>/dev/null || exit 1
  sleep "$MONITOR_INTERVAL_S" & wait $!
done
