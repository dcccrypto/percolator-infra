# shellcheck shell=bash
# Runs once per task as root, before every other container, then exits. It writes the secret files (0400, one volume per container, so a container
# sees only its own) and the plain config files, and gives each writable volume to the uid that uses it. Prints nothing: values never reach a log.
#   SECRET_MAP  "ENVVAR=container/file@uid ..."   PLAIN_MAP  same, value = gzip + base64   OWN_MAP  "dir@uid ..."   V = mount root of the volumes
set -eu
umask 077
V=${V:-/v}
own() { [ "$(id -u)" != 0 ] || chown "$1:$1" "$2"; }
put() { # NAME=dir/file@uid ; content on stdin
  local rest=${1#*=}; local dst=$V/${rest%@*} uid=${rest##*@}
  cat > "$dst"; chmod 0400 "$dst"; own "$uid" "$dst"
}
for t in ${OWN_MAP:-}; do own "${t##*@}" "$V/${t%@*}"; chmod 0700 "$V/${t%@*}"; done
for t in ${SECRET_MAP:-}; do
  n=${t%%=*}
  [ -n "${!n:-}" ] || { echo "init: a secret value is empty: ${t#*=}" >&2; exit 1; }
  printf '%s' "${!n}" | put "$t"
done
for t in ${PLAIN_MAP:-}; do n=${t%%=*}; printf '%s' "${!n}" | base64 -d | gunzip | put "$t"; done
