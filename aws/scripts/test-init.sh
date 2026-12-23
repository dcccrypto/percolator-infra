#!/bin/bash
# Test of aws/modules/task/init.sh in a temp dir (as a normal user, so ownership is not checked): file content, mode, refusal of an empty secret, silence.
set -euo pipefail
I=$(cd "$(dirname "$0")/.." && pwd)/modules/task/init.sh
T=$(mktemp -d); trap 'chmod -R u+rwx "$T"; rm -rf "$T"' EXIT
mkdir -p "$T/sec-k" "$T/cfg-k" "$T/data" "$T/tmp-k"
fail() { echo "FAIL: $1"; exit 1; }
S0='[1,2,3]' P0=$(printf 'a: 1\nb: "x y"\n' | gzip | base64 | tr -d '\n') V="$T" \
  SECRET_MAP="S0=sec-k/key.json@10001" PLAIN_MAP="P0=cfg-k/c.yml@10001" OWN_MAP="data@10001 tmp-k@10001 sec-k@10001 cfg-k@10001" \
  bash -c "$(cat "$I")" > "$T/out" 2>&1 || fail "init exited non-zero: $(cat "$T/out")"
[ "$(cat "$T/sec-k/key.json")" = '[1,2,3]' ] || fail "secret content"
[ "$(cat "$T/cfg-k/c.yml")" = "$(printf 'a: 1\nb: "x y"\n')" ] || fail "config content"
[ "$(ls -l "$T/sec-k/key.json" | cut -c1-10)" = "-r--------" ] || fail "secret mode"
[ "$(ls -ld "$T/data" | cut -c1-10)" = "drwx------" ] || fail "volume mode"
[ ! -s "$T/out" ] || fail "init printed something"
if S0='' V="$T" SECRET_MAP="S0=sec-k/other.json@10001" bash -c "$(cat "$I")" > "$T/out" 2>&1; then fail "an empty secret was accepted"; fi
grep -q 'sec-k/other.json' "$T/out" || fail "the refusal does not name the file"
echo "init.sh: ok"
