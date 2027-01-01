#!/usr/bin/env bash
set -euo pipefail
case ${TANGLED_INPUT_TARGET:-} in
	production)
		vm=galaiko
		tag=exedev
		host=exedev
		trial=false
		;;
	trial | cleanup-trial)
		vm=galaiko-test
		tag=computer-trial
		host=trial
		trial=true
		;;
	*)
		echo 'Specify TARGET=production, trial or cleanup-trial' >&2
		exit 1
		;;
esac
sha=${TANGLED_SHA:?}
[[ $sha =~ ^[0-9a-f]{40}$ && $(git rev-parse HEAD) == "$sha" ]]
[[ $(git ls-remote "$TANGLED_REPO_URL" refs/heads/master | cut -f1) == "$sha" ]] || {
	echo 'Deploy only the current master'
	exit 1
}

umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf %s "${EXE_SSH_KEY_B64:?}" | base64 -d >"$tmp/key"
printf %s "${RESTIC_ENV_B64:?}" | base64 -d >"$tmp/environment"
unset EXE_SSH_KEY_B64 RESTIC_ENV_B64
printf '%s\n' 'exe.dev ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINSTINaL9QSpFQg2CaCbux/Pwh5fLvPGSyA24zaCTaei' >"$tmp/hosts"
exe() {
	ssh -F /dev/null -i "$tmp/key" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=15 -o UserKnownHostsFile="$tmp/hosts" -o StrictHostKeyChecking=yes exe.dev "$@"
}
# The exe.dev lobby does not propagate the guest's exit code. Check for an
# explicit acknowledgement, including after reconnects during the handoff.
remote() {
	exe "ssh -l root $vm 'export PATH=/run/current-system/sw/bin:\$PATH; $*'"
}
check() {
	remote "$* && echo computer-ok" | grep -qx computer-ok
}
wait_for() {
	for _ in {1..45}; do
		if check "$@" 2>/dev/null; then return; fi
		sleep 2
	done
	echo "Timed out waiting for $vm: $*" >&2
	exit 1
}
unit() {
	local name=$1 command=$2 state
	state=$(remote "systemctl show -p ActiveState --value $name.service")
	if [[ $state == failed ]]; then
		check "systemctl reset-failed $name.service"
	fi
	if [[ $state != activating && $state != active ]]; then
		check "systemd-run --unit=$name --working-directory=$src --property=Type=oneshot --remain-after-exit --property=TimeoutStartSec=90min $command"
	fi
	while true; do
		state=$(remote "systemctl show -p ActiveState --value $name.service")
		case $state in
			active) return ;;
			activating) sleep 10 ;;
			*)
				remote "journalctl -u $name -n 16 -o cat --no-pager"
				exit 1
				;;
		esac
	done
}

info=$(exe ls --l --json | jq -ce --arg vm "$vm" '.vms | map(select(.vm_name == $vm))')
if [[ $info != '[]' ]]; then
	jq -e --arg tag "$tag" '.[0].tags | index($tag) != null' <<<"$info" >/dev/null
fi
if [[ $TANGLED_INPUT_TARGET == cleanup-trial ]]; then
	if [[ $info != '[]' ]]; then exe rm galaiko-test; fi
	exit 0
fi
if [[ $info == '[]' ]]; then
	echo "Creating private $vm from exeuntu"
	exe new --name "$vm" --tag "$tag" --disk 100 --no-email --setup-script /dev/stdin <<'SETUP'
#!/bin/bash
sudo touch /root/computer-new-vm
SETUP
	wait_for 'test -f /root/computer-new-vm'
fi

src=/root/computer-$sha
# Ship the exact Spindle checkout, not a GitHub mirror or a moving ref.
if ! check "test -e $src/.uploaded"; then
	git archive "$sha" | check "mkdir -p $src && tar -xf - -C $src && touch $src/.uploaded"
fi
if ! check 'test -e /etc/NIXOS'; then
	check 'test -f /root/computer-new-vm'
	echo 'Building the first NixOS generation'
	unit computer-bootstrap "bash scripts/bootstrap.sh $trial"
	# The first restart hands PID 1 to NixOS. The second refreshes exe.dev's
	# injected SSH service against the new filesystem and login accounts.
	exe restart "$vm"
	sleep 20
	exe restart "$vm"
	wait_for 'test -f /etc/NIXOS && test -f /etc/exedev-bootstrap'
fi
if check 'test -f /etc/exedev-bootstrap && test ! -f /var/lib/backup-restore/done'; then
	check 'install -Dm600 /dev/stdin /run/exedev/environment && test -s /run/exedev/environment' <"$tmp/environment"
fi

echo "Deploying $sha to $vm"
unit "computer-deploy-$sha" "bash scripts/activate.sh $host"
if $trial; then
	exe restart "$vm"
	wait_for 'test -e /etc/exedev-trial && systemctl is-active --quiet caddy && systemctl is-active --quiet rudolfs'
	check 'test ! -e /run/exedev/environment && test ! -e /var/lib/tailscale/authkey && test -s /etc/rudolfs/nikita.users && test -s /etc/nix/rex.netrc'
	check 'curl -sS -H Host:lfs.computer.galaiko.rocks -o /dev/null -w %{http_code} http://127.0.0.1:8080/ | grep -q 401'
	echo 'Private NixOS trial passed after reboot'
else
	exe share port "$vm" 8080
	exe share set-public "$vm"
	domains=$(exe domain ls --json "$vm")
	for domain in computer.galaiko.rocks '*.computer.galaiko.rocks'; do
		if ! jq -e --arg domain "$domain" 'any(.domains[]?; .domain == $domain)' <<<"$domains" >/dev/null; then
			exe domain add "$vm" "$domain"
		fi
	done
fi
