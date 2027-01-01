{ pkgs, ... }:
let
  home = "/var/lib/robot";
  # These are tool requirements, not private account or data-path configuration.
  toolEnvironment = {
    AGENT_BROWSER_EXECUTABLE_PATH = pkgs.lib.getExe pkgs.chromium;
    FONTCONFIG_FILE = toString (
      pkgs.makeFontsConf {
        fontDirectories = [ pkgs.dejavu_fonts ];
      }
    );
  };
  # unstable for a fresher build.
  amp = pkgs.unstable.amp-cli;
  runner = pkgs.writeShellScript "amp-runner" ''
    set -eu
    # Load user-owned configuration after dropping privileges.
    envfile=$HOME/.config/amp-runner/env
    if [ ! -f "$envfile" ]; then
      echo "amp-runner: $envfile missing; place AMP_API_KEY=... there. Retrying." >&2
      exit 1
    fi
    set -a
    . "$envfile"
    set +a
    if [ -z "''${AMP_API_KEY:-}" ]; then
      echo "amp-runner: AMP_API_KEY unset in $envfile. Retrying." >&2
      exit 1
    fi
    exec ${amp}/bin/amp --no-tui --amp-env --runner-id exedev --remote-control-terminal \
      --discover-dirs="$HOME" --discover-depth 3
  '';
in
{
  home-manager.users.robot.imports = [ ./home ];
  systemd.services.home-manager-robot = {
    requires = [ "backup-restore.service" ];
    after = [ "backup-restore.service" ];
  };

  users.users.robot = {
    uid = 2002;
    group = "robot";
    inherit home;
    createHome = true;
    isSystemUser = true;
    shell = pkgs.bashInteractive;
    description = "Amp runner";
    packages = with pkgs; [
      amp
      chromium
      agent-browser
      himalaya
      calendula
      cardamum
      sops
      age
      gh
      tangled-cli
      curl
      jq
      ripgrep
      coreutils
      findutils
      gnused
      python3
      openssl
      nodejs_22
      git
      jujutsu
      tmux
      fd
      ledger
      qrencode
    ];
  };
  users.groups.robot.gid = 2002;

  # User-owned ingress configuration remains reloadable without root.
  services.ingress.tenants.robot.upstreamPort = 8084;

  exedev.backup.paths = [ home ];

  systemd.services.amp-runner = {
    wantedBy = [ "multi-user.target" ];
    requires = [ "home-manager-robot.service" ];
    after = [ "home-manager-robot.service" ];
    # Account tools plus the system shell, Nix, SSH, and privileged wrappers.
    path = [
      "/run/wrappers"
      "/etc/profiles/per-user/robot"
      "/run/current-system/sw"
    ];
    environment = toolEnvironment // {
      HOME = home;
      TZ = "Europe/Stockholm";
      SSL_CERT_FILE = "/etc/ssl/certs/ca-certificates.crt";
      NIX_SSL_CERT_FILE = "/etc/ssl/certs/ca-certificates.crt";
      NODE_EXTRA_CA_CERTS = "/etc/ssl/certs/ca-certificates.crt";
    };
    serviceConfig = {
      User = "robot";
      WorkingDirectory = home;
      ExecStart = runner;
      Restart = "always";
      RestartSec = 30;
    };
    startLimitIntervalSec = 0;
  };
}
