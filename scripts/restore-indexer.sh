#!/bin/bash
# Restore a host's indexer DB from the Litestream replica on its PEER (point in time optional), then start the indexer on it.
# Run ON the host that needs the DB (over ssh as deploy). usage: restore-indexer.sh SOURCE_HOST [TIMESTAMP_RFC3339]
# RESTORE_HOOK (optional): a command run after the DB is restored and before the indexer starts (the exercise counts rows in the restored file with it).
#   SOURCE_HOST = whose backup to restore (this host's own name after a disk loss, or the dead host's name when taking over its history)
set -euo pipefail
SRC=${1:?source host name}; AT=${2:-}
cd /opt/percolator
DC=(docker compose --env-file release.env -f compose.yml); [ -f compose.override.yml ] && DC+=(-f compose.override.yml)
"${DC[@]}" stop indexer litestream
# restore into the indexer volume through a one-off litestream container (same image, same peer key)
"${DC[@]}" run --rm --no-deps -e HOST_NAME="$SRC" --entrypoint sh litestream -c "
  set -e; mv -f /data/lean.sqlite /data/lean.sqlite.before-restore-\$(date +%s) 2>/dev/null || true; rm -f /data/lean.sqlite-wal /data/lean.sqlite-shm
  litestream restore -config /etc/litestream.yml ${AT:+-timestamp $AT} /data/lean.sqlite && ls -l /data/lean.sqlite"
[ -z "${RESTORE_HOOK:-}" ] || bash -c "$RESTORE_HOOK"
"${DC[@]}" up -d indexer litestream
# /health turns 200 after the first full pass: 2-3 min on the free devnet RPC as a rule, over 5 min when that is slow
end=$((SECONDS + 900))
while [ $SECONDS -lt $end ]; do curl -fsS -m 5 http://127.0.0.1:8791/health && echo && exit 0; sleep 5; done
echo "indexer not healthy 15 min after the restore:"; curl -sS -m 5 http://127.0.0.1:8791/health || true; exit 1
