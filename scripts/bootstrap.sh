#!/usr/bin/env bash
# Run only on a fresh exeuntu guest, never on a running NixOS machine.
set -euo pipefail
test -f /root/computer-new-vm
test ! -e /etc/NIXOS
test -x /usr/local/bin/init
src=$PWD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
curl -fsSL --retry 3 https://releases.nixos.org/nix/nix-2.34.1/nix-2.34.1-x86_64-linux.tar.xz -o nix.tar.xz
echo '92fc64a0740353215dec590508b9008cc8bd8e7c3d2b387a65da28146a78442f  nix.tar.xz' | sha256sum -c -
tar xf nix.tar.xz
cd nix-2.34.1-x86_64-linux
mkdir -p /nix/store
cp -a store/. /nix/store/
bin=(/nix/store/*-nix-2.34.1/bin)
export PATH="${bin[0]}:$PATH"
export NIX_CONFIG='build-users-group =
max-jobs = 1
cores = 1'
nix-store --load-db <.reginfo
cd "$src"
nix-build scripts/bootstrap.nix --arg trial "$1" -A init -o /root/exe-init
nix-build scripts/bootstrap.nix --arg trial "$1" -A system -o /root/bootstrap-system
nix-env -p /nix/var/nix/profiles/system --set "$(readlink -f /root/bootstrap-system)"
test -x /nix/var/nix/profiles/system/init
install -m 755 /root/exe-init /usr/local/bin/init.nixos
mv /usr/local/bin/init.nixos /usr/local/bin/init
touch /root/transition-on-next-boot
sync
