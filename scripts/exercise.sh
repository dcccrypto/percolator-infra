#!/bin/bash
# Exercise the hosting scripts on a disposable Linux+Docker host (a GitHub Actions runner): deploy, automatic rollback, indexer point-in-time restore.
# usage: exercise.sh prep|deploy|rollback|restore|count|report      (env: EX_KEEPER_SHA EX_INDEXER_SHA EX_FAKE_SHA - not KEEPER_SHA: an exported KEEPER_SHA would override release.env in compose - see .github/workflows/exercise.yml)
# Throwaway secrets only (generated unfunded keypair, random lease secret); nothing secret is printed. The keeper runs DRY: it signs nothing.
set -euo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd)
OUT=${EXERCISE_DIR:-/tmp/percolator-exercise}; mkdir -p "$OUT"
export MONITOR_SHA=cccccccccccccccccccccccccccccccccccccccc DEPLOY_SKIP_PULL=1 DEPLOY_OVERRIDE_DIR=$HERE/hosts/exercise HEALTH_PORTS="8080 8791"
DB=/var/lib/docker/volumes/percolator_indexer-data/_data/lean.sqlite
say() { echo "$(date -u +%T) [exercise] $*"; }
result() { # result NAME PASS|FAIL text
  echo "- $2 **$1**: $3" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"; echo "$2 $1: $3" | tee -a "$OUT/results.txt"
}
dc() { (cd /opt/percolator && docker compose --env-file release.env -f compose.yml -f compose.override.yml "$@"); }
health_codes() { for p in $HEALTH_PORTS; do printf '%s=%s ' "$p" "$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$p/health" || true)"; done; }
all_healthy() { for p in $HEALTH_PORTS; do curl -fsS -m 5 -o /dev/null "http://127.0.0.1:$p/health" || return 1; done; }

genkey() { # a fresh ed25519 keypair as a Solana keypair json (64 bytes: seed + public key); unfunded
  local d; d=$(mktemp -d)
  openssl genpkey -algorithm ed25519 -outform DER -out "$d/p"
  python3 -I -c '
import subprocess, sys
p = sys.argv[1]
seed = open(p, "rb").read()[-32:]
pub = subprocess.run(["openssl", "pkey", "-inform", "DER", "-in", p, "-pubout", "-outform", "DER"], capture_output=True, check=True).stdout[-32:]
print(list(seed + pub))' "$d/p"
  rm -rf "$d"
}

prep() { # the parts of scripts/bootstrap-host.sh that matter on a runner: dirs, helper, sudoers, host.env
  sudo apt-get install -y -q sqlite3 >/dev/null
  sudo install -d -m 0755 /etc/percolator /opt/percolator
  sudo install -d -m 0700 /etc/percolator/secrets
  for s in keeper pusher indexer litestream cloudflared monitor; do sudo install -d -m 0500 -o 10001 -g 10001 "/etc/percolator/secrets/$s"; done
  sudo chown "$(id -u):$(id -g)" /opt/percolator
  sudo install -d -m 0755 -o 10001 -g 10001 /opt/percolator/replica
  mkdir -p /opt/percolator/manifest-keeper  # keeper manifest: same stack, but a percolator program id with no markets (see hosts/exercise/compose.override.yml)
  jq '.programs.percolator.id = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"' "$HERE/hosts/manifest/devnet/stack-manifest.public.json" > /opt/percolator/manifest-keeper/stack-manifest.public.json
  # the helper exactly as bootstrap-host.sh writes it
  sed -n "/<<'HELPER'\$/,/^HELPER\$/p" "$HERE/scripts/bootstrap-host.sh" | sed '1d;$d' | sudo tee /usr/local/sbin/percolator-put-secret >/dev/null
  sudo chmod 0755 /usr/local/sbin/percolator-put-secret
  echo "$(id -un) ALL=(root) NOPASSWD: /usr/local/sbin/percolator-put-secret" | sudo tee /etc/sudoers.d/percolator >/dev/null; sudo chmod 0440 /etc/sudoers.d/percolator
  echo "HOST_NAME=exercise-a" | sudo tee /etc/percolator/host.env >/dev/null
  say "host prepared: $(sudo ls -ld /etc/percolator/secrets/keeper | awk '{print $1, $3}') $(wc -l < /usr/local/sbin/percolator-put-secret) helper lines"
}

deploy() { # exercise 1: release 1 with deploy-host.sh in local mode
  local t0=$SECONDS
  KEEPER_KEYPAIR_JSON=$(genkey) LEASE_SECRET=$(openssl rand -hex 32) RPC_PRIMARY_URL=https://api.devnet.solana.com \
    "$HERE/scripts/deploy-host.sh" local none devnet "$EX_KEEPER_SHA" "$EX_INDEXER_SHA" 2>&1 | tee "$OUT/deploy1.log" || { result "deploy release 1" FAIL "deploy-host.sh failed"; return 1; }
  local total=$((SECONDS - t0)) healthy; healthy=$(sed -n 's/.*healthy after \([0-9]*\) s.*/\1/p' "$OUT/deploy1.log" | head -1)
  grep -q "KEEPER_SHA=$EX_KEEPER_SHA" /opt/percolator/release.env || { result "deploy release 1" FAIL "release.env does not name release 1"; return 1; }
  all_healthy || { result "deploy release 1" FAIL "health: $(health_codes)"; return 1; }
  # the keeper really is dry
  local klog; klog=$(dc logs keeper 2>&1)
  if ! grep -q "DRY-RUN" <<< "$klog"; then result "deploy release 1" FAIL "keeper log has no DRY-RUN notice"; return 1; fi
  result "deploy release 1" PASS "healthy after ${healthy:-?} s (deploy-host.sh ${total} s in total, ports $(health_codes)keeper DRY-RUN confirmed in its log)"
}

rollback() { # exercise 2: release 2 whose keeper image crash-loops
  local d t0 rc=0; d=$(mktemp -d)
  printf 'FROM ghcr.io/dcccrypto/percolator-lean-keeper:%s\nENTRYPOINT ["/bin/sh","-c","echo deliberate crash of the exercise release 2; exit 1"]\nCMD []\n' "$EX_KEEPER_SHA" > "$d/Dockerfile"
  docker build -q -t "ghcr.io/dcccrypto/percolator-lean-keeper:$EX_FAKE_SHA" "$d" >/dev/null; rm -rf "$d"
  t0=$SECONDS
  DEPLOY_HEALTH_SECS=60 "$HERE/scripts/deploy-host.sh" local none devnet "$EX_FAKE_SHA" "$EX_INDEXER_SHA" 2>&1 | tee "$OUT/deploy2.log" || rc=${PIPESTATUS[0]}
  local took=$((SECONDS - t0)) why=""
  [ "$rc" != 0 ] || why="deploy-host.sh exited 0 for a crash-looping release; "
  grep -q "KEEPER_SHA=$EX_KEEPER_SHA" /opt/percolator/release.env || why+="release.env not back on release 1; "
  grep -q "ROLLBACK to KEEPER_SHA=$EX_KEEPER_SHA" /opt/percolator/releases.log || why+="no ROLLBACK line in releases.log; "
  all_healthy || why+="health after rollback: $(health_codes); "
  [ "$(dc ps -q keeper | xargs docker inspect -f '{{.Config.Image}}')" = "ghcr.io/dcccrypto/percolator-lean-keeper:$EX_KEEPER_SHA" ] || why+="keeper container is not release 1; "
  grep -q "rollback healthy" "$OUT/deploy2.log" || why+="no 'rollback healthy' line; "
  if [ -n "$why" ]; then result "automatic rollback" FAIL "$why"; return 1; fi
  local rh; rh=$(sed -n 's/.*rollback healthy after \([0-9]*\) s.*/\1/p' "$OUT/deploy2.log" | head -1)
  result "automatic rollback" PASS "release 2 unhealthy for 60 s, then ROLLBACK to release 1 and healthy again ${rh:-?} s later; deploy-host.sh exit $rc after ${took} s in total; exit non-zero, release.env back on release 1, ROLLBACK in releases.log, ports $(health_codes)"
}

count() { # row counts of a consistent copy of the indexer DB: prints "<total> <per table> integrity=<ok>"
  local src=$DB t tot=0 n line="" tmp; tmp=$(mktemp -d)
  sudo sqlite3 "$src" ".backup $tmp/c.sqlite"
  for t in seen lean_events trades lp_vault_events markets; do
    n=$(sudo sqlite3 "$tmp/c.sqlite" "select count(*) from $t"); tot=$((tot + n)); line+="$t=$n "
  done
  echo "$tot $line integrity=$(sudo sqlite3 "$tmp/c.sqlite" 'pragma integrity_check')"
  sudo rm -rf "$tmp"
}

restore() { # exercise 3: litestream point-in-time restore
  local wait1=${EX_INDEX_SECS:-150} wait2=${EX_MORE_SECS:-180} c1 pre t1 post rc=0 t0 restored
  say "indexing for $wait1 s"; sleep "$wait1"
  c1=$(count); say "T1 count: $c1"
  sleep 10; t1=$(date -u +%Y-%m-%dT%H:%M:%SZ); say "T1 = $t1"
  say "more indexing for $wait2 s"; sleep "$wait2"
  sleep 3; pre=$(count); say "pre-restore count: $pre"
  dc logs --tail 5 litestream 2>&1 | sed 's/^/litestream: /' || true
  t0=$SECONDS
  RESTORE_HOOK="'$HERE/scripts/exercise.sh' count > '$OUT/restored.count'" "$HERE/scripts/restore-indexer.sh" exercise-a "$t1" 2>&1 | tee "$OUT/restore.log" || rc=${PIPESTATUS[0]}
  local took=$((SECONDS - t0))
  if [ "$rc" != 0 ]; then result "indexer point-in-time restore" FAIL "restore-indexer.sh exit $rc"; return 1; fi
  restored=$(cat "$OUT/restored.count"); say "restored DB: $restored"
  post=$(count)
  local ct=${c1%% *} cp=${pre%% *} cr=${restored%% *} why=""
  [[ $restored == *"integrity=ok" ]] || why+="restored DB integrity: ${restored##*integrity=}; "
  all_healthy || why+="health: $(health_codes); "
  [ "$cr" -ge "$ct" ] || why+="restored count $cr < T1 count $ct; "
  [ "$cr" -le "$cp" ] || why+="restored count $cr > pre-restore count $cp; "
  if [ -n "$why" ]; then result "indexer point-in-time restore" FAIL "$why (T1 $ct, restored $cr, pre $cp)"; return 1; fi
  local note=""
  [ "$cp" -gt "$ct" ] || note=" NOTE: devnet gave the indexer no new rows between T1 and the restore, so the bounds are equal and the point-in-time cut is not discriminated"
  [ "$cr" -lt "$cp" ] || { [ "$cp" -eq "$ct" ] || note=" NOTE: restored count equals the pre-restore count (replica was current at T1 cut or rows arrived before T1 only)"; }
  result "indexer point-in-time restore" PASS "T1=$t1 count T1 $ct <= restored $cr <= pre-restore $cp (post-restore $(echo "$post" | cut -d' ' -f1)); restore-indexer.sh to healthy ${took} s; restored DB integrity ok, replica = file on a second volume (production: sftp to the peer host).$note"
}

report() { { echo; echo "Evidence: the step logs of this run (deploy1.log, deploy2.log, restore.log are also uploaded as the artifact)."; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"; ! grep -q '^FAIL' "$OUT/results.txt" && [ "$(grep -c '^PASS' "$OUT/results.txt")" = 3 ]; }

"${1:?usage: exercise.sh prep|deploy|rollback|restore|count|report}" "${@:2}"
