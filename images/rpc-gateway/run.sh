#!/bin/sh
# rpc-gateway entry: Sentry wiring, then the gateway. Secrets are files (GW_UPSTREAM_FILE = keyed upstream urls, GW_WS_URL_FILE = websocket url, SENTRY_DSN_FILE = DSN; the last
# defaults to /run/secrets/sentry-dsn when that file exists): none of them is put in the environment here, and the DSN is read in-process by obs.mjs. Never run with `set -x`.
set +x
SECRETS_DIR=${SECRETS_DIR:-/run/secrets}
unset SENTRY_DSN SENTRY_AUTH_TOKEN
if [ -z "${SENTRY_DSN_FILE:-}" ] && [ -r "$SECRETS_DIR/sentry-dsn" ]; then SENTRY_DSN_FILE="$SECRETS_DIR/sentry-dsn"; export SENTRY_DSN_FILE; fi
if [ -n "${SENTRY_DSN_FILE:-}" ]; then
  [ -r "$SENTRY_DSN_FILE" ] || { echo "entry: SENTRY_DSN_FILE is not readable" >&2; exit 2; }
  OBS_COMPONENT=${OBS_COMPONENT:-gateway}; OBS_ENTRY_MATCH=${OBS_ENTRY_MATCH:-'gateway\.mjs$'}; export OBS_COMPONENT OBS_ENTRY_MATCH
  NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import file:///app/obs.mjs"; export NODE_OPTIONS
fi
exec node /app/gateway.mjs
