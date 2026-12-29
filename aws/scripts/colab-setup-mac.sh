#!/usr/bin/env bash
# After `tofu apply` in aws/colab: one access key for percolator-colab-mac into the login keychain, and the
# colab-job config. The secret is never printed, never written to a file, never on a command line.
set -euo pipefail
account=${1:?usage: colab-setup-mac.sh <account id>}
[[ $account =~ ^[0-9]{12}$ ]] || { echo "account id: 12 digits" >&2; exit 2; }

if security find-generic-password -s colab-job-s3 >/dev/null 2>&1; then
  echo "keychain item colab-job-s3 exists; delete it first to make a new key" >&2
  exit 1
fi

umask 077
aws iam create-access-key --user-name percolator-colab-mac \
  --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text |
  { read -r id secret
    printf 'add-generic-password -U -s colab-job-s3 -a colab-job -w "%s:%s"\n' "$id" "$secret" | security -i >/dev/null; }

security find-generic-password -s colab-job-s3 >/dev/null || { echo "the key did not reach the keychain" >&2; exit 1; }
mkdir -p "$HOME/.config/colab-job"
printf '{"bucket": "percolator-colab-%s", "region": "eu-west-2"}\n' "$account" > "$HOME/.config/colab-job/config.json"
echo "done: new colab-job jobs use s3://percolator-colab-$account"
