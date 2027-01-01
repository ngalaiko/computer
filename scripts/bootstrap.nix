# Minimal first generation: bring up SSH and restore credentials before
# evaluating the private host flake. Use the same nixpkgs as the host.
{
  trial ? false,
}:
let
  pin = (builtins.fromJSON (builtins.readFile ../flake.lock)).nodes.nixpkgs.locked;
  nixpkgs = builtins.fetchTarball {
    url = "https://codeload.github.com/NixOS/nixpkgs/tar.gz/${pin.rev}";
    sha256 = pin.narHash;
  };
  machine = import (nixpkgs + "/nixos") {
    system = "x86_64-linux";
    configuration = {
      imports = [
        ../modules/nixos/exedev/platform.nix
        ../modules/nixos/exedev/backup.nix
      ];
      system.stateVersion = "26.05";
      documentation.enable = false;
      users.mutableUsers = false;
      users.allowNoPasswordLogin = true;
      users.users.exedev = {
        isNormalUser = true;
        uid = 1000;
      };
      nix.settings = {
        experimental-features = [
          "nix-command"
          "flakes"
        ];
        netrc-file = "/etc/nix/rex.netrc";
      };
      # CI explicitly starts restore after the transition and before switch.
      systemd.timers.restic-backups-b2.enable = false;
      systemd.timers.restic-backups-b2-prune.enable = false;
      exedev.backup.trial = trial;
      environment.etc."exedev-bootstrap".text = if trial then "trial" else "production";
    };
  };
  inherit (machine) pkgs;
in
{
  inherit (machine) system;
  init = pkgs.writeShellScript "init" ''
    set -eu
    export PATH=${
      pkgs.lib.makeBinPath [
        pkgs.coreutils
        pkgs.util-linux
      ]
    }
    export container=oci

    # exeuntu's OCI command is /usr/local/bin/init. Move its directories
    # aside only on the first boot of a newly provisioned VM.
    if [ -e /root/transition-on-next-boot ]; then
      mkdir -m 0700 /exeuntu-backup
      mv /etc /var /usr /bin /sbin /lib /lib64 /exeuntu-backup/
      mkdir -p /etc /var /usr/local/bin /bin
      cp /exeuntu-backup/etc/{hosts,hostname,resolv.conf} /etc/
      touch /etc/machine-id
      install -m755 /exeuntu-backup/usr/local/bin/init /usr/local/bin/init
      printf '%s\n' 'root:x:0:0:root:/root:/bin/sh' 'exedev:x:1000:100::/home/exedev:/bin/sh' 'sshd:x:22:22::/var/empty:/bin/sh' >/etc/passwd
      printf '%s\n' 'root:x:0:' 'wheel:x:1:' 'sshd:x:22:' 'users:x:100:' >/etc/group
      mv /root/transition-on-next-boot /exeuntu-backup/
    fi

    mountpoint -q /run || mount -t tmpfs -o mode=0755,nosuid,nodev,strictatime tmpfs /run
    [ -f /sys/fs/cgroup/cgroup.controllers ] || mount -t cgroup2 none /sys/fs/cgroup
    if mountpoint -q /proc/sys; then mount -o remount,rw /proc/sys; fi
    if [ -s /var/lib/exedev/environment ]; then
      install -Dm600 /var/lib/exedev/environment /run/exedev/environment
    fi
    exec /nix/var/nix/profiles/system/init
  '';
}
