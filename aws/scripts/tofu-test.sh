#!/bin/bash
# `tofu test` of aws/devnet, on a temp copy that lets the test delete what it made (tests/allow_destroy_override.tf). No cloud call: the provider is
# mocked. One run takes about 10 GB of memory.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
export TF_PLUGIN_CACHE_DIR=${TF_PLUGIN_CACHE_DIR:-$HOME/.cache/tofu-plugins}; mkdir -p "$TF_PLUGIN_CACHE_DIR"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
cp -R "$ROOT/aws" "$ROOT/hosts" "$T/"
cd "$T/aws/devnet"
rm -rf .terraform ./*.tfstate* local.auto.tfvars
cp tests/allow_destroy_override.tf .
tofu init -backend=false -input=false -no-color > /dev/null
tofu test -no-color -var-file=devnet.tfvars -var-file=tests/running.tfvars -var account_id=000000000000
