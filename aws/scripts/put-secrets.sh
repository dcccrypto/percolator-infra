#!/bin/bash
# Store the AWS-only secrets as SSM Parameter Store SecureStrings (standard tier, free). The operator runs it with their own credentials.
# Values go from the file to the API (file://): never on a command line, never printed.
# usage: put-secrets.sh DIR
#   DIR (mode 0700) holds one file each: keeper-keypair  pusher-keypair  hermes-key  tunnel-token
#   and, only if the switch is on in devnet.tfvars: rpc-urls (keyed_rpc)  sentry-dsn (sentry)  pushfeed-keypair (longtail_pushers)
# Only the files that are present are stored; all four of the first line must be there the first time (a task does not start without them).
# Upgrade, guardian and admin keys NEVER go here (the container refuses them too).
set -euo pipefail
set +x
D=${1:?directory with the files}
D=$(cd "$D" && pwd)
node "$(dirname "$0")/check-keys.mjs" "$D" # a Mac or admin key is stopped here, before it leaves the machine
found=0
for n in keeper-keypair pusher-keypair hermes-key tunnel-token rpc-urls sentry-dsn pushfeed-keypair; do
  [ -e "$D/$n" ] || continue
  [ -s "$D/$n" ] || { echo "empty file: $D/$n" >&2; exit 2; }
  aws ssm put-parameter --region eu-west-2 --name "/percolator-devnet/$n" --type SecureString --overwrite --value "file://$D/$n" --query Version --output text > /dev/null
  echo "stored: /percolator-devnet/$n"
  found=$((found + 1))
done
[ "$found" -gt 0 ] || { echo "nothing to store in $D" >&2; exit 2; }
