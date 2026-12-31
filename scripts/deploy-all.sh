#!/bin/bash
# Roll one release over every host of an environment: standby hosts first, the current keeper leader LAST (its restart hands the lease
# to an already-upgraded standby). Stops at the first host that fails (that host rolls itself back; later hosts are untouched).
# usage: deploy-all.sh ENV KEEPER_SHA INDEXER_SHA MONITOR_SHA      (LEASE_SECRET in env to find the leader; without it, inventory order)
set -euo pipefail
ENV=${1:?}; KSHA=${2:?}; ISHA=${3:?}; export MONITOR_SHA=${4:?MONITOR_SHA (percolator-lean SHA of the monitor image) is required}
HERE=$(cd "$(dirname "$0")/.." && pwd)
mapfile -t ROWS < <(grep -v '^\s*#' "$HERE/hosts/inventory/$ENV.txt" | awk 'NF>=2{print $1" "$2}')
[ ${#ROWS[@]} -ge 1 ] || { echo "no hosts in hosts/inventory/$ENV.txt"; exit 2; }
LEADER=""
if [ -n "${LEASE_SECRET:-}" ]; then LEADER=$(LEASE_SECRET=$LEASE_SECRET node "$HERE/scripts/lease-status.mjs" "$ENV/keeper" | jq -r '.holder // "" | split("/")[0]'); fi
echo "keeper leader now: ${LEADER:-unknown}"
ORDER=(); for r in "${ROWS[@]}"; do [ "${r%% *}" != "$LEADER" ] && ORDER+=("$r"); done; for r in "${ROWS[@]}"; do [ "${r%% *}" = "$LEADER" ] && ORDER+=("$r"); done
for r in "${ORDER[@]}"; do "$HERE/scripts/deploy-host.sh" "${r%% *}" "${r##* }" "$ENV" "$KSHA" "$ISHA"; done
echo "release $KSHA / $ISHA / monitor $MONITOR_SHA live on: $(printf '%s ' "${ORDER[@]%% *}")"
