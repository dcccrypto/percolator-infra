#!/bin/bash
# smoke.sh IMAGE KIND   (KIND = monitor | gateway). Runs the image the way a Fargate task does: read-only root filesystem, /data (monitor) and /tmp as the only writable paths,
# all capabilities dropped, uid 10001, secrets as 0400 files owned by that user, a stub Sentry. Checks: the container stays up, /health answers 200, the Sentry "started" event
# arrives (exactly once for the monitor over several passes), no secret in the logs, the container config env or any process environment. Needs docker, curl, node (sudo if present).
set -u
IMG=${1:?image}; KIND=${2:?kind}; HERE=$(cd "$(dirname "$0")" && pwd)
SENTRY_PORT=18900; T=$(mktemp -d); chmod 755 "$T"; mkdir -p "$T/secrets" "$T/config"; NAME=smoke-$KIND-$$; SENTRY=""
SUDO=""; sudo -n true 2>/dev/null && SUDO="sudo -n"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1; [ -n "$SENTRY" ] && kill "$SENTRY" 2>/dev/null; [ -n "${ALERT:-}" ] && kill "$ALERT" 2>/dev/null; $SUDO rm -rf "$T"; }
trap cleanup EXIT
fail() { echo "SMOKE FAIL ($KIND): $*"; echo "--- container logs"; docker logs "$NAME" 2>&1 | tail -50; echo "--- sentry stub"; tail -10 "$T/sentry.log" 2>/dev/null; exit 1; }
echo "http://smokekey@127.0.0.1:$SENTRY_PORT/1" > "$T/secrets/sentry-dsn"
node "$HERE/obs/fake-sentry.mjs" $SENTRY_PORT "$T/sentry.log" >"$T/sentry.err" 2>&1 & SENTRY=$!
for _ in $(seq 1 30); do curl -s -m 1 -o /dev/null -X POST "http://127.0.0.1:$SENTRY_PORT/probe" && break; sleep 0.3; done
kill -0 "$SENTRY" 2>/dev/null || fail "the Sentry stub is not running: $(cat "$T/sentry.err" 2>/dev/null)"
RO=(--read-only --tmpfs "/tmp:uid=10001,gid=10001,mode=1777" --cap-drop ALL --security-opt no-new-privileges --user 10001:10001)
case "$KIND" in
monitor)
  cp "${SMOKE_MANIFEST:-$HERE/../hosts/manifest/devnet/stack-manifest.public.json}" "$T/config/stack-manifest.public.json"
  node -e 'require("http").createServer((q,r)=>{let b="";q.on("data",d=>b+=d).on("end",()=>{require("fs").appendFileSync(process.argv[1],b+"\n");r.end("ok")})}).listen(18795)' "$T/alerts.log" & ALERT=$!
  PORT=8090; WAIT=45
  EXTRA=(--tmpfs "/data:uid=10001,gid=10001,mode=0755" -v "$T/config:/config:ro" -e MONITOR_RPC_URL=http://127.0.0.1:9 -e MONITOR_INTERVAL_S=10 -e "MONITOR_CHECKS=freshness,state,keeper,integrity" -e ALERT_WEBHOOK_URL=http://127.0.0.1:18795/alert)
  STARTED="obs: monitor started" ;;
gateway)
  echo "http://127.0.0.1:9/secret-upstream-path-$RANDOM$RANDOM" > "$T/secrets/upstreams"
  PORT=8821; WAIT=20
  EXTRA=(-e "GW_PORT=$PORT" -e GW_UPSTREAMS=http://127.0.0.1:9 -e GW_WS=0 -e GW_UPSTREAM_FILE=/run/secrets/upstreams)
  STARTED="obs: gateway started" ;;
*) fail "unknown kind" ;;
esac
# the values to hunt for are listed BEFORE the files are handed to uid 10001 (the runner could not read them afterwards)
WATCH="$T/watch.txt"; : > "$WATCH"
for f in "$T"/secrets/*; do while IFS= read -r line || [ -n "$line" ]; do [ ${#line} -ge 8 ] && { printf '%s\t%s\n' "$(basename "$f")" "$line" >> "$WATCH"; case "$(basename "$f")" in rpc-url|upstreams) printf '%s\t%s\n' "$(basename "$f")" "${line##*/}" >> "$WATCH" ;; esac; }; done < "$f"; done
printf 'dsn-key\tsmokekey\n' >> "$WATCH"
printf 'env-dsn\tenvkey\n' >> "$WATCH"   # the DSN passed as an env var: it must reach no service process (entry.sh / run.sh unset it)
for f in "$T"/secrets/*; do grep -q "^$(basename "$f")	" "$WATCH" || fail "no watch entry for secret file $(basename "$f") (empty file, or no value of 8+ characters)"; done
[ "$(wc -l < "$WATCH")" -ge 2 ] || fail "the watch list is empty: the secret scan would prove nothing"
if [ -n "$SUDO" ]; then $SUDO chown -R 10001:10001 "$T/secrets" "$T/config"; $SUDO find "$T/secrets" "$T/config" -type f -exec chmod 0400 {} +; $SUDO chmod 0500 "$T/secrets" "$T/config"; else find "$T/secrets" "$T/config" -type f -exec chmod 644 {} +; fi
docker run -d --name "$NAME" --network host "${RO[@]}" -v "$T/secrets:/run/secrets:ro" -e "SENTRY_DSN=http://envkey@127.0.0.1:$SENTRY_PORT/1" "${EXTRA[@]}" "$IMG" >/dev/null || fail "docker run"
i=0; while [ $i -lt $WAIT ]; do sleep 1; i=$((i+1)); [ "$(docker inspect -f '{{.State.Running}}' "$NAME")" = true ] || fail "container exited after ${i}s (exit $(docker inspect -f '{{.State.ExitCode}}' "$NAME"))"; done
c=$(curl -s -o "$T/h.json" -w '%{http_code}' -m 3 "http://127.0.0.1:$PORT/health" || true)
[ "$c" = 200 ] || fail "/health answered HTTP $c: $(head -c 300 "$T/h.json" 2>/dev/null)"
[ "$(docker inspect -f '{{.RestartCount}}' "$NAME")" = 0 ] || fail "container restarted"
[ "$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' "$NAME")" = true ] || fail "the container was not started with a read-only root filesystem"
docker exec -u 0 "$NAME" sh -c 'touch /app/probe 2>/dev/null' && fail "the root filesystem is writable, even for root"
for _ in $(seq 1 10); do grep -q "$STARTED" "$T/sentry.log" 2>/dev/null && break; sleep 1; done
grep -q "$STARTED" "$T/sentry.log" || fail "the Sentry started event never arrived"
grep -q "key=MISSING" "$T/sentry.log" && fail "an event arrived without the DSN key"
n=$(grep -c "$STARTED" "$T/sentry.log"); [ "$n" = 1 ] || fail "$n started events (expected exactly 1: a monitor pass must not send one)"
if [ "$KIND" = monitor ]; then e=$(grep -c " error " "$T/sentry.log" || true); [ "$e" = 0 ] || fail "$e error events from monitor passes (a pass reports crashes only; its findings go to the alert sinks)"; fi
# secrets: not in the logs, the container's configured env, the Sentry payloads, and (except the keyed rpc url, which entry.sh puts in the service env) not in any process env
docker logs "$NAME" > "$T/logs.txt" 2>&1
docker inspect -f '{{json .Config.Env}}' "$NAME" > "$T/cfgenv.txt"
docker exec -e SENTRY_DSN= "$NAME" sh -c 'for f in /proc/[0-9]*/environ; do tr "\0" "\n" < "$f" 2>/dev/null; done' > "$T/procenv.txt"
docker exec -e SENTRY_DSN= "$NAME" sh -c 'for p in /proc/[0-9]*; do c=$(tr "\0" " " < "$p/cmdline" 2>/dev/null); case "$c" in *tini*|*entry.sh*|*run.sh*) continue ;; esac; tr "\0" "\n" < "$p/environ" 2>/dev/null; done' > "$T/procenv-children.txt"
[ -s "$T/procenv.txt" ] || fail "could not read the process environments (check cannot run)"
grep -q "^OBS_RELEASE_SHA=" "$T/procenv.txt" || fail "the image's own env (OBS_RELEASE_SHA) is not visible in any process env: the scan cannot see environments"
[ -s "$T/procenv-children.txt" ] || fail "no service process environment could be read"
while IFS=$'\t' read -r name val; do
  for w in logs.txt cfgenv.txt sentry.log.raw; do [ "$name$w" = env-dsncfgenv.txt ] && continue; [ -f "$T/$w" ] && grep -qF -- "$val" "$T/$w" && fail "the content of $name is in $w"; done
  if [ "$name" = env-dsn ]; then grep -qF -- "$val" "$T/procenv-children.txt" && fail "the env SENTRY_DSN reached a service process (entry.sh / run.sh must unset it)"; continue; fi
  grep -qF -- "$val" "$T/procenv.txt" && fail "the content of $name is in a process environment"
done < "$WATCH"
echo "VERIFIED smoke ($KIND): up ${WAIT}s read-only as uid 10001, /health 200 $(head -c 200 "$T/h.json"), sentry: $(grep "$STARTED" "$T/sentry.log" | head -1 | cut -c1-110)"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "- smoke \`$KIND\`: up ${WAIT}s read-only, /health 200, one Sentry started event" >> "$GITHUB_STEP_SUMMARY"
exit 0
