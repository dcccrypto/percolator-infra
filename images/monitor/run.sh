#!/bin/sh
# one monitor pass every MONITOR_INTERVAL_S (the Mac ran it from launchd StartInterval 60); results appended to /data/passes.jsonl.
# Keeper health: KEEPER_HEALTH_FILES (comma list, e.g. the keeper volume mounted read-only) and/or the keeper's HTTP health via the indexer/alert path.
set -u
node /app/health.mjs & HP=$!
trap 'kill $HP 2>/dev/null; exit 0' TERM INT
while :; do
  set -- --manifest "$MONITOR_MANIFEST" --once --format json --alerts --cluster "$MONITOR_CLUSTER" --state-file /data/state.json --heartbeat-file /data/heartbeat.json --deep-every "$MONITOR_DEEP_EVERY"
  [ -n "${MONITOR_INDEXER_URL:-}" ] && set -- "$@" --indexer "$MONITOR_INDEXER_URL"
  [ -n "${MONITOR_CHECKS:-}" ] && set -- "$@" --checks "$MONITOR_CHECKS"   # a second container runs conservation on its own, slower cycle
  for f in $(echo "${KEEPER_HEALTH_FILES:-}" | tr ',' ' '); do set -- "$@" --keeper-health-file "$f"; done
  out=$(node /app/ops/monitor/check.mjs "$@" 2>/data/last.err); rc=$?
  printf '{"at":"%s","rc":%s,"result":%s}\n' "$(date -u +%FT%TZ)" "$rc" "$(printf '%s' "$out" | tail -c 200000 | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.stringify(JSON.parse(s)))}catch{process.stdout.write(JSON.stringify({unparsed:s.slice(-2000)}))}})')" >> /data/passes.jsonl
  [ "$(wc -c < /data/passes.jsonl)" -gt 50000000 ] && mv -f /data/passes.jsonl /data/passes.jsonl.1
  kill -0 $HP 2>/dev/null || exit 1
  sleep "$MONITOR_INTERVAL_S" & wait $!
done
