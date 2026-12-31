#!/bin/bash
# Mock plan: fake credentials, no AWS call, state in a temp dir. usage: offline-plan.sh [out.json] [extra tofu plan args]
# e.g. aws/scripts/offline-plan.sh /tmp/plan.json -var-file=tests/running.tfvars
# -var plan_read= shows what an apply says while hold.tf holds
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
OUT=${1:-/dev/null}; [ $# -gt 0 ] && shift
mkdir -p "$(dirname "$OUT")"; OUT=$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")
export TF_PLUGIN_CACHE_DIR=${TF_PLUGIN_CACHE_DIR:-$HOME/.cache/tofu-plugins}; mkdir -p "$TF_PLUGIN_CACHE_DIR" # one provider download, not one per run
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
tar -C "$ROOT" --exclude .terraform -cf - aws hosts | tar -C "$T" -xf -
cd "$T/aws/devnet"
# the S3 backend is replaced by local state in the temp copy
printf 'terraform {\n  backend "local" {}\n}\n' > backend_override.tf
tofu init -input=false -no-color > /dev/null
HELD=$(sed -n 's/^locals { held = "\(.*\)" }$/\1/p' hold.tf) # the plan is read here: nothing is applied
tofu plan -input=false -no-color -var offline=true -var plan_read="$HELD" -var account_id=000000000000 -var alert_email=alerts@example.invalid -var-file=devnet.tfvars "$@" -out="$T/plan.bin" > "$T/plan.txt" || { grep -A12 Error "$T/plan.txt"; exit 1; }
grep -E '^Plan:' "$T/plan.txt"
tofu show -json "$T/plan.bin" > "$T/plan.json"
[ "$OUT" = /dev/null ] || cp "$T/plan.json" "$OUT"
python3 - "$T/plan.json" <<'E'
import collections, json, sys
c = collections.Counter(r["type"] for r in json.load(open(sys.argv[1]))["resource_changes"] if "create" in r["change"]["actions"])
print("\n".join(f"  {n:3} {t}" for t, n in sorted(c.items())))
E
