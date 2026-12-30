#!/bin/bash
# Store the AWS-only secrets as SSM Parameter Store SecureStrings (standard tier, free). The operator runs it with their own credentials.
# Values go from the file to the API (file://): never on a command line, never printed.
# usage: put-secrets.sh DIR
#   DIR (mode 0700) holds one file each. The first time: keeper-keypair  rpc-urls (the keyed RPC url, one line).
#   Only with the switch on in devnet.tfvars: tunnel-token (tunnel)  indexer-ws-url (indexer_own_key)  pusher-keypair + hermes-key (pyth_pusher)
#   sentry-dsn (sentry)  pushfeed-keypair (longtail_pushers)  saver-rpc-url (keeper = "saver" with saver_keyed_node: a keyed devnet url, one line)
#   helper-keypair (helper = true)
#   seat-a-keypair seat-a-rpc-urls seat-a-ws-key seat-a-pool-key-1 seat-a-pool-key-3 (seats.a)  seat-a-tunnel-token (its tunnel); the same for b
#   (rpc-urls: a keyed devnet url; a second provider's url may follow on the same line as ",url;rate=12"; ws-key: a Helius key alone, one line, for the price server's websocket; pool-key-<n>: a Helius key alone, for
#   the pool reads that the provider settings name "POOL_KEY_<n>")
#   limits-token (limits_store: 64 characters from `openssl rand -hex 32`, one line; the site gets the same value)
# Only the files that are present are stored. A task does not start while a parameter of a switch that is on is missing.
# Upgrade, guardian and admin keys NEVER go here (the container refuses them too).
set -euo pipefail
set +x
D=${1:?directory with the files}
D=$(cd "$D" && pwd)
node "$(dirname "$0")/check-keys.mjs" "$D" # a Mac or admin key is stopped here, before it leaves the machine
found=0
for n in keeper-keypair rpc-urls tunnel-token indexer-ws-url pusher-keypair hermes-key sentry-dsn pushfeed-keypair \
  saver-rpc-url limits-token helper-keypair \
  seat-a-keypair seat-a-rpc-urls seat-a-ws-key seat-a-pool-key-1 seat-a-pool-key-3 seat-a-tunnel-token \
  seat-b-keypair seat-b-rpc-urls seat-b-ws-key seat-b-pool-key-1 seat-b-pool-key-3 seat-b-tunnel-token; do
  [ -e "$D/$n" ] || continue
  [ -s "$D/$n" ] || { echo "empty file: $D/$n" >&2; exit 2; }
  aws ssm put-parameter --region eu-west-2 --name "/percolator-devnet/$n" --type SecureString --overwrite --value "file://$D/$n" --query Version --output text > /dev/null
  echo "stored: /percolator-devnet/$n"
  found=$((found + 1))
done
[ "$found" -gt 0 ] || { echo "nothing to store in $D" >&2; exit 2; }
