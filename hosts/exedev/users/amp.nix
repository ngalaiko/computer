{
  pkgs,
  ...
}:
let
  home = "/var/lib/amp";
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
  tangled =
    let
      version = "0.1.0";
      system = pkgs.stdenv.hostPlatform.system;
      src = pkgs.fetchurl {
        url = "https://tangled.org/tangled.org/core/tags/cli-v${version}/download/tangled-v${version}-${system}.tar.gz";
        hash =
          {
            x86_64-linux = "sha256-lEWQ8ib2BEf4kYb+scBih+sUYIQ9rOxXU+QVCBoO23M=";
            aarch64-linux = "sha256-zEFhiSABnL8HAVoRDfVLQmrqyYG7fFgJ6gxw6NoV/9U=";
          }
          .${system};
      };
    in
    pkgs.runCommand "tangled-${version}" { } ''
      mkdir -p $out
      tar xzf ${src} --strip-components=1 -C $out
    '';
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
  # Supply the account and tools; the agent owns its backed-up home contents.
  users.users.amp = {
    uid = 2002;
    group = "amp";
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
      assistant-calendar
      sops
      age
      gh
      tangled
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
  users.groups.amp.gid = 2002;

  # User-owned ingress configuration remains reloadable without root.
  services.ingress.tenants.amp = {
    upstreamPort = 8084;
  };

  exedev.backup.paths = [ home ];

  systemd.services.amp-runner = {
    wantedBy = [ "multi-user.target" ];
    # Restore the user-owned configuration before starting the runner.
    requires = [ "backup-restore.service" ];
    after = [ "backup-restore.service" ];
    # Account tools plus the system shell, Nix, SSH, and privileged wrappers.
    path = [
      "/run/wrappers"
      "/etc/profiles/per-user/amp"
      "/run/current-system/sw"
    ];
    environment = toolEnvironment // {
      HOME = home;
      SSL_CERT_FILE = "/etc/ssl/certs/ca-certificates.crt";
      NIX_SSL_CERT_FILE = "/etc/ssl/certs/ca-certificates.crt";
      NODE_EXTRA_CA_CERTS = "/etc/ssl/certs/ca-certificates.crt";
    };
    serviceConfig = {
      User = "amp";
      WorkingDirectory = home;
      ExecStart = runner;
      Restart = "always";
      RestartSec = 30;
    };
    startLimitIntervalSec = 0;
  };
}
