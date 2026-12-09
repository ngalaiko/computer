# encore work setup: darwin-level homebrew plus the home-manager config.
_: {
  homebrew = {
    brews = [
      "e2fsprogs"
      "squashfs"
    ];

    casks = [
      "1password"
      "claude" # Anthropic's Claude desktop app; hosts the Claude Code desktop experience
      "discord"
      "linear"
      "notion"
      "paper-design" # paper.design canvas design tool
      "slack"
      "vercel" # not in nixpkgs (nodePackages removed); npm tarball needs its own deps
    ];
  };

  home-manager.users."nikita" =
    {
      inputs,
      pkgs,
      ...
    }:
    let
      # Pin the upstream release; nixpkgs lags behind.
      stripe-cli = pkgs.stdenvNoCC.mkDerivation (finalAttrs: {
        pname = "stripe-cli";
        version = "1.55.15";
        src = pkgs.fetchurl {
          url = "https://github.com/stripe/stripe-cli/releases/download/v${finalAttrs.version}/stripe_${finalAttrs.version}_mac-os_arm64.tar.gz";
          hash = "sha256-psCgWED80ynkTc2pWaHc3XpHNRbyDotnAJNXB3bFtRQ=";
        };
        sourceRoot = ".";
        installPhase = ''
          runHook preInstall
          install -Dm755 stripe "$out/bin/stripe"
          runHook postInstall
        '';
      });
    in
    {
      imports = [
        (
          {
            config,
            lib,
            pkgs,
            ...
          }:
          let
            upstream = inputs.encore.packages.${pkgs.stdenv.hostPlatform.system}.encore;
            release = {
              version = "2.0.3";
              checksums = {
                darwin_arm64 = "5dca7c4fa2e754ef8d3d65679f79dbc0ce02c2f23b33f7459f7d989a8d00e098";
                darwin_amd64 = "5b79b45963d7fc76ed21dbaa27dab40a4de4fc7b7f3f767e14ce530ef1dbc0bb";
                linux_arm64 = "b5cce6694d695c31a98b7aa68642927986c14129cbd05e6720ff7932b032a993";
                linux_amd64 = "db832ed89c4a39426a3e6896f815e8f2e0160826c9eb0d32e87352da2519061d";
              };
            };
          in
          import "${inputs.encore}/hm-module.nix" {
            inherit config lib pkgs;
            # TODO: Drop the CDN pin when the upstream stable package catches up.
            encore =
              if lib.versionAtLeast upstream.version release.version then
                upstream
              else
                pkgs.callPackage "${inputs.encore}/encore-v2.nix" {
                  channel = "stable";
                  inherit release;
                };
          }
        )
      ];

      home.packages = with pkgs; [
        ansible
        awscli2
        cmake
        protobuf
        pulumi
        pulumiPackages.pulumi-go
        pkgs.unstable.clickhouse
        overmind
        docker-compose
        cloudflared
        cue
        (google-cloud-sdk.withExtraComponents [ google-cloud-sdk.components.bigtable ])
        pgcli
        pnpm
        zig
        cargo-zigbuild
        stripe-cli
        semgrep
        inputs.dash0-cli.packages.${pkgs.stdenv.hostPlatform.system}.dash0
      ];

      agents.skills.encore-service = "${inputs.encore-agents-setup}/skills/encore-service";

      agents.pi = {
        mcpServers = {
          cloudflare.url = "https://mcp.cloudflare.com/mcp";
          dash0.url = "https://api.europe-west4.gcp.dash0.com/mcp";
          linear.url = "https://mcp.linear.app/mcp";
          plain.url = "https://mcp.plain.com/mcp";
          paper.url = "http://127.0.0.1:29979/mcp";
        };
      };

      programs.claude-code = {
        mcpServers.plain = {
          type = "http";
          url = "https://mcp.plain.com/mcp";
        };
        settings.enabledPlugins."dash0@claude-plugins-official" = true;
      };

      programs.encore = {
        enable = true;
        settings = {
          browser = "never";
        };
      };

      programs.fish.shellInit = ''
            # google-cloud-sdk
        	fish_add_path --global --move --path "/opt/homebrew/share/google-cloud-sdk/bin"
            # encore bin folder
        	fish_add_path --global --move --path "$HOME/bin"
      '';

      programs.fish.functions.pgprod = {
        argumentNames = [ "db" ];
        body = ''
          set -l socket "/tmp/ssh-pg-$db.sock"
          set -l remote "ubuntu@platform-prod-a1"

          echo "Opening tunnel..."
          ssh -fN -M -S "$socket" -L 5433:localhost:5432 "$remote"

          echo "Connecting to DB..."
          env PGPASSWORD=(gcloud secrets versions access latest --secret="DatabasePassword_admin" --project=encore-prod-secrets) \
            pgcli -h localhost -p 5433 -U platform-admin "$db" -d platform \
            --prompt (printf '\x1b[31mprod-platform>\x1b[0m ')

          echo "Closing tunnel..."
          ssh -S "$socket" -O exit "$remote"
        '';
      };

      # work identity, scoped by repo path
      xdg.configFile."jj/conf.d/encore.toml".text = ''
        --when.repositories = ["~/Developer/encoredev"]

        [user]
        email = "nikita@encore.dev"
      '';
    };
}
