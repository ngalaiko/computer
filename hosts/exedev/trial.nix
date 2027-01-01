# Exercise the production closure without joining the tailnet, running
# personal agents or writing any snapshots from a partial restore.
{ lib, ... }:
{
  environment.etc."exedev-trial".text = "private";
  systemd.timers.restic-backups-b2.enable = false;
  systemd.timers.restic-backups-b2-prune.enable = false;
  systemd.services =
    lib.genAttrs
      [
        "amp-runner"
        "dasha-amp-runner"
        "obsidian-sync"
        "vault-sync"
        "wherenow"
        "tailscaled"
        "tailscaled-autoconnect"
        "tailscaled-set"
        "rex-login-server"
        "rex-tailscale-serve"
      ]
      (_: {
        unitConfig.ConditionPathExists = "!/etc/exedev-trial";
      });
}
