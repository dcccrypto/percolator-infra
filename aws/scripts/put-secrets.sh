#!/bin/bash
# Fill one task's secret from local files. The operator runs it (needs AWS credentials); values go file -> stdin -> Secrets Manager and are never printed.
# usage: put-secrets.sh keeper-a|keeper-b|indexer DIR
#   DIR holds one file per key (mode 0600):
#     keeper-a   keeper_keypair  pusher_keypair  hermes_key  rpc_urls
#     keeper-b   the same four, plus discord_webhook
#     indexer    rpc_urls  tunnel_token
#   rpc_urls: keyed RPC urls, one per line (tried after the free endpoint). It may not be empty.
set -euo pipefail
set +x
T=${1:?keeper-a|keeper-b|indexer}; D=${2:?directory with the files}
case "$T" in
  keeper-a) KEYS="keeper_keypair pusher_keypair hermes_key rpc_urls" ;;
  keeper-b) KEYS="keeper_keypair pusher_keypair hermes_key rpc_urls discord_webhook" ;;
  indexer) KEYS="rpc_urls tunnel_token" ;;
  *) echo "unknown task $T" >&2; exit 2 ;;
esac
for k in $KEYS; do [ -s "$D/$k" ] || { echo "missing or empty: $D/$k" >&2; exit 2; }; done
python3 -I -c '
import json, sys, pathlib
d = pathlib.Path(sys.argv[1])
print(json.dumps({k: (d / k).read_text().strip() for k in sys.argv[2:]}))' "$D" $KEYS \
  | aws secretsmanager put-secret-value --region eu-west-2 --secret-id "percolator-devnet/$T" --secret-string file:///dev/stdin --query VersionId --output text
echo "stored: $KEYS"
