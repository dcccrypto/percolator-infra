#!/bin/bash
# One-time setup of a fresh Ubuntu 24.04 VM as a Percolator host. Run as root (cloud-init user-data or ssh).
# usage: TS_AUTHKEY_FILE=/root/ts.key DEPLOY_PUBKEY="ssh-ed25519 ..." PEER_PUBKEY="ssh-ed25519 ..." bootstrap-host.sh HOST_NAME
# After it: no inbound port is open to the internet; deploys and the peer's backups come in over Tailscale only.
set -euo pipefail
HOST_NAME=${1:?host name, e.g. perc-a}
: "${TS_AUTHKEY_FILE:?}" "${DEPLOY_PUBKEY:?}" "${PEER_PUBKEY:?}"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl ufw unattended-upgrades jq
# time sync: the lease arbiter refuses requests whose timestamp is > 30 s off, so a host with a bad clock can't lead (fails closed).
# chrony slews and steps only at boot (makestep 1.0 3); bootstrap fails if the clock is not synced within ~60 s.
apt-get install -y -q chrony && systemctl enable --now chrony
chronyc waitsync 30 0.5 0 2 || { echo "clock not synced (chrony): fix before running the keeper" >&2; exit 4; }
# Docker from Docker's apt repo (pinned major via apt preferences is overkill for now; compose v2 plugin)
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get update -q && apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-compose-plugin
# Tailscale (the only way in)
curl -fsSL https://tailscale.com/install.sh | sh
tailscale up --authkey "file:$TS_AUTHKEY_FILE" --hostname "$HOST_NAME" --ssh=false
rm -f "$TS_AUTHKEY_FILE"
# firewall: nothing inbound except over tailscale0
ufw default deny incoming; ufw default allow outgoing; ufw allow in on tailscale0; ufw --force enable
# deploy user (CI) and backup user (peer's litestream, sftp only into /backup)
id deploy >/dev/null 2>&1 || useradd -m -s /bin/bash -G docker deploy
install -d -m 0700 -o deploy -g deploy /home/deploy/.ssh; echo "$DEPLOY_PUBKEY" > /home/deploy/.ssh/authorized_keys; chown deploy:deploy /home/deploy/.ssh/authorized_keys; chmod 0600 /home/deploy/.ssh/authorized_keys
id lsbackup >/dev/null 2>&1 || useradd -M -d /backup -s /usr/sbin/nologin lsbackup
install -d -m 0755 -o root -g root /backup; install -d -m 0700 -o lsbackup -g lsbackup /backup/peer
install -d -m 0700 /etc/ssh/authorized_keys.d; echo "$PEER_PUBKEY" > /etc/ssh/authorized_keys.d/lsbackup; chmod 0644 /etc/ssh/authorized_keys.d/lsbackup
cat > /etc/ssh/sshd_config.d/50-percolator.conf <<'CONF'
PasswordAuthentication no
PermitRootLogin prohibit-password
Match User lsbackup
  AuthorizedKeysFile /etc/ssh/authorized_keys.d/lsbackup
  ChrootDirectory /backup
  ForceCommand internal-sftp -d /peer
  AllowTcpForwarding no
  X11Forwarding no
CONF
systemctl reload ssh || systemctl reload sshd
# config + secrets dirs (secrets: written only by the deploy, root-owned, read by the containers' uid 10001)
install -d -m 0755 /etc/percolator /opt/percolator
install -d -m 0700 /etc/percolator/secrets
for s in keeper pusher indexer litestream cloudflared monitor; do install -d -m 0500 -o 10001 -g 10001 /etc/percolator/secrets/$s; done
chown deploy:deploy /opt/percolator
# the deploy user writes secrets ONLY through this helper (stdin -> /etc/percolator/secrets/<service>/<name>, 0400 uid 10001)
cat > /usr/local/sbin/percolator-put-secret <<'HELPER'
#!/bin/bash
set -euo pipefail
svc=${1:?}; name=${2:?}
[[ $svc =~ ^(keeper|pusher|indexer|litestream|cloudflared|monitor)$ ]] || { echo "bad service" >&2; exit 2; }
[[ $name =~ ^[a-z0-9][a-z0-9._-]{0,40}$ ]] || { echo "bad name" >&2; exit 2; }
d=/etc/percolator/secrets/$svc; t=$(mktemp "$d/.tmp.XXXXXX")
cat > "$t"; [ -s "$t" ] || { rm -f "$t"; echo "empty secret refused" >&2; exit 3; }
chown 10001:10001 "$t"; chmod 0400 "$t"; mv -f "$t" "$d/$name"
HELPER
chmod 0755 /usr/local/sbin/percolator-put-secret
echo 'deploy ALL=(root) NOPASSWD: /usr/local/sbin/percolator-put-secret' > /etc/sudoers.d/percolator; chmod 0440 /etc/sudoers.d/percolator
echo "HOST_NAME=$HOST_NAME" > /etc/percolator/host.env
# automatic security updates; reboot window 04:30 UTC (services come back by themselves: restart unless-stopped)
cat > /etc/apt/apt.conf.d/52percolator <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
CONF
systemctl enable --now unattended-upgrades docker
echo "bootstrap done: $HOST_NAME ($(tailscale ip -4))"
