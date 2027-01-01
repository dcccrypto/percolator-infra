#!/bin/bash
# Is a plan that deletes the seats' disks or the database bucket refused (lifecycle.prevent_destroy)? Offline: a made-up state that holds only these
# five, fake credentials, -refresh=false, no cloud call, nothing is applied. Exit 0: each case is refused for each address it names. Exit 1: one is not.
# usage: destroy-refused.sh
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
export TF_PLUGIN_CACHE_DIR=${TF_PLUGIN_CACHE_DIR:-$HOME/.cache/tofu-plugins}; mkdir -p "$TF_PLUGIN_CACHE_DIR"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
cp -R "$ROOT/aws" "$ROOT/hosts" "$T/"
cd "$T/aws/devnet"
rm -rf .terraform ./*.tfstate* local.auto.tfvars
printf 'terraform {\n  backend "local" {}\n}\n' > backend_override.tf
python3 - <<'E'
import json
def res(type, name, instances):
    return {"mode": "managed", "type": type, "name": name, "provider": 'provider["registry.opentofu.org/hashicorp/aws"]', "instances": instances}
bucket = "percolator-devnet-indexer-000000000000"
disks = [{"index_key": k, "schema_version": 0, "attributes": {"id": "fs-" + k, "encrypted": True}} for k in ("a-copy", "a-keep", "b-copy", "b-keep")]
state = {"version": 4, "terraform_version": "1.11.5", "serial": 1, "lineage": "destroy-refused", "outputs": {}, "resources": [
    res("aws_efs_file_system", "seat", disks),
    res("aws_s3_bucket", "indexer", [{"schema_version": 0, "attributes": {"id": bucket, "bucket": bucket}}]),
]}
json.dump(state, open("terraform.tfstate", "w"))
E
tofu init -input=false -no-color > /dev/null
HELD=$(sed -n 's/^locals { held = "\(.*\)" }$/\1/p' hold.tf)
DISKS='aws_efs_file_system.seat["a-copy"] aws_efs_file_system.seat["a-keep"] aws_efs_file_system.seat["b-copy"] aws_efs_file_system.seat["b-keep"]'
BAD=0

refused() { # what, the addresses (space separated), then the plan's arguments
  local what=$1 want=$2; shift 2
  local rc=0
  tofu plan -json -input=false -refresh=false -var offline=true -var plan_read="$HELD" -var alert_email=alerts@example.invalid \
    -var-file=devnet.tfvars "$@" > plan.jsonl || rc=$?
  python3 - "$what" "$rc" "$want" <<'E' || BAD=1
import json, sys
what, rc, want = sys.argv[1], int(sys.argv[2]), sys.argv[3].split()
errors = []
for line in open("plan.jsonl"):
    d = json.loads(line).get("diagnostic")
    if d and d["severity"] == "error":
        errors.append(" ".join((d["summary"] + ". " + d.get("detail", "")).split()))
missing = [a for a in want if not any(e.startswith("Instance cannot be destroyed") and f"Resource {a} has lifecycle.prevent_destroy" in e for e in errors)]
if rc == 0 or missing:
    print(f"NOT REFUSED: {what} (exit {rc}; not named: {' '.join(missing) or '-'})")
    for e in errors:
        print("  " + e[:200])
    sys.exit(1)
print(f"refused: {what} ({len(want)} named)")
E
}

refused "a destroy plan" "$DISKS aws_s3_bucket.indexer" -destroy -var account_id=000000000000
refused "the seats taken out of the settings" "$DISKS" -var account_id=000000000000 -var 'seats={}'
refused "another name for the bucket" "aws_s3_bucket.indexer" -var account_id=111111111111
exit $BAD
