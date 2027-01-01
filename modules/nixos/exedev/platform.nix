{ lib, pkgs, ... }:
{
  boot.isContainer = true;

  # Nix fetches git+https flake inputs before user profiles exist.
  environment.systemPackages = [ pkgs.gitMinimal ];

  # exe.dev's init owns DNS, /etc/hosts, /etc/hostname and the network.
  networking = {
    hostName = "";
    useDHCP = false;
    useHostResolvConf = false;
    resolvconf.enable = false;
    firewall.enable = false;
  };
  environment.etc.hosts.enable = false;

  # Privilege-separation account for exe.dev's injected sshd; without it
  # every connection fails during the handshake.
  users.users.sshd = {
    uid = 22;
    isSystemUser = true;
    group = "sshd";
    home = "/var/empty";
  };
  users.groups.sshd.gid = 22;

  # Provider-managed mounts and early-boot units, as in exe.dev's exeuntu.
  systemd.units =
    lib.genAttrs
      [
        "-.mount"
        "etc-hosts.mount"
        "etc-hostname.mount"
        "etc-resolv.conf.mount"
        "systemd-remount-fs.service"
      ]
      (_: {
        enable = lib.mkForce false;
      });
}
