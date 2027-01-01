# Restic reads B2 credentials from a root-only file under /run. Backups and
# retention run on separate timers; a fresh disk is restored on first boot.
{
  pkgs,
  config,
  lib,
  ...
}:
let
  inherit (lib) mkOption types;
  cfg = config.exedev.backup;
  envFile = "/run/exedev/environment";

  # Every restic op is scoped to this host. Without it, a repo shared with
  # another machine restores whichever box wrote the newest snapshot, and
  # forget --prune applies retention across both boxes.
  scope = [
    "--host"
    cfg.host
    "--tag"
    "auto"
  ];

  common = {
    environmentFile = envFile;
    initialize = true;
  };

  restic = "${pkgs.restic}/bin/restic" + lib.optionalString cfg.trial " --no-lock";
  includes = lib.optionalString cfg.trial " --include /etc/nix/rex.netrc --include /etc/rudolfs";
  restored = "/var/lib/backup-restore/done";
in
{
  options.exedev.backup = {
    host = mkOption {
      type = types.str;
      default = "exedev";
      description = ''
        restic --host for this machine's snapshots; backup, forget and
        restore-on-boot are confined to it. Must be unique per machine sharing
        a repo. Fixed rather than the OS hostname because exe.dev boxes share
        hostnames.
      '';
    };
    trial = lib.mkEnableOption "a read-only bootstrap test with no user data or backup timers";
    paths = mkOption {
      type = types.listOf types.str;
      default = [ ];
      description = "Absolute paths to back up; restored to the same locations on a fresh disk.";
    };
  };

  config = {
    services.restic.backups = {
      b2 = common // {
        inherit (cfg) paths;
        extraBackupArgs = scope;
        exclude = [
          "__pycache__"
          ".venv"
          "venv"
          "node_modules"
          # pi plugins installed at runtime (`pi install npm:…`) are not
          # regeneratable; last match wins, so this re-includes them.
          "!**/.pi/**/node_modules"
          ".cache"
          "checkpoints"
          "backups"
        ];
        timerConfig.OnCalendar = "*:0/15";
      };
      # --prune repacks pack files (B2 API calls + egress); run it daily, not
      # per backup.
      b2-prune = common // {
        pruneOpts = scope ++ [
          "--keep-last 24"
          "--keep-hourly 24"
          "--keep-daily 14"
        ];
        timerConfig.OnCalendar = "03:17";
      };
    };

    systemd.services = {
      restic-backups-b2 = {
        # Never snapshot an unrestored disk.
        unitConfig = {
          ConditionFileNotEmpty = envFile;
          ConditionPathExists = restored;
        };
        # A stuck preflight or backup must not block future timer runs.
        serviceConfig.TimeoutStartSec = "1h";
      };
      restic-backups-b2-prune.unitConfig.ConditionFileNotEmpty = envFile;

      # Runs as root, so restic restores the snapshot's numeric owners. Order
      # services that need restored state after this unit. Only a fresh disk is
      # restored: a reboot keeps newer local state.
      backup-restore = {
        wantedBy = [ "multi-user.target" ];
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ];
        unitConfig = {
          ConditionFileNotEmpty = envFile;
          ConditionPathExists = "!${restored}";
        };
        restartIfChanged = false;
        serviceConfig = {
          Type = "oneshot";
          RemainAfterExit = true;
          EnvironmentFile = envFile;
          CacheDirectory = "restic-backups-b2";
          StateDirectory = "backup-restore";
          TimeoutStartSec = "1h";
        };
        environment.RESTIC_CACHE_DIR = "/var/cache/restic-backups-b2";
        script = ''
          set -euo pipefail
          snapshots="$(${restic} snapshots ${lib.escapeShellArgs scope} --json)"
          if [ "$snapshots" = '[]' ]; then
            echo "restore: no snapshots for host ${cfg.host} yet" >&2
            touch ${restored}
            exit 0
          fi
          ${restic} restore latest ${lib.escapeShellArgs scope}${includes} --target /
          touch ${restored}
        '';
      };
    };
  };
}
