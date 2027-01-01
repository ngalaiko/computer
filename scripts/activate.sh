#!/usr/bin/env bash
# Runs under systemd on the VM so a long restore/build survives CI disconnects.
set -euo pipefail
export PATH=/run/current-system/sw/bin:/run/wrappers/bin
exec 9>/run/computer-deploy.lock
flock -n 9
host=$1
if [[ -f /etc/exedev-bootstrap ]]; then
	echo "Restoring from B2"
	systemctl start backup-restore
	test -f /var/lib/backup-restore/done
	test -s /etc/nix/rex.netrc
	test -s /etc/rudolfs/nikita.users
	if [[ $host == trial ]]; then
		rm -f /run/exedev/environment
	else
		test -s /var/lib/tailscale/authkey
		install -Dm600 /run/exedev/environment /var/lib/exedev/environment
	fi
fi
echo "Activating $host"
GC_FREE_SPACE_DIVISOR=10 nixos-rebuild switch --max-jobs 2 --cores 2 --flake "path:$PWD?dir=hosts/exedev#$host"
test -s /etc/nix/rex.netrc
systemctl is-active --quiet caddy
systemctl is-active --quiet rudolfs
if [[ $host == trial ]]; then
	test -e /etc/exedev-trial
	test ! -e /run/exedev/environment
else
	systemctl is-active --quiet tailscaled
	tailscale status --json >/dev/null
fi
