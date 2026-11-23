{
  config,
  lib,
  pkgs,
  ...
}:
let
  subagentSettings = builtins.fromJSON (builtins.readFile ./pi/subagents/config.json);
  subagentProfiles = builtins.fromJSON (builtins.readFile ./pi/subagents/profiles.json);
  subagentFiles = lib.mapAttrs' (
    name: profile:
    let
      frontmatter = profile // {
        inherit name;
        extensions = [ "${config.home.homeDirectory}/.pi/agent/subagent-extensions/command-guards.ts" ];
        skills = true;
        allowed_subagents = false;
        prompt_mode = "replace";
        inherit_context = false;
        isolation = "off";
      };
    in
    lib.nameValuePair ".pi/agent/agents/${name}.md" {
      text =
        "---\n"
        + lib.concatStringsSep "\n" (
          lib.mapAttrsToList (key: value: "${key}: ${builtins.toJSON value}") frontmatter
        )
        + "\n---\n\n"
        + builtins.readFile ./AGENTS.md
        + "\n"
        + builtins.readFile (
          if name == "small-worker" then ./pi/subagents/worker.md else ./pi/subagents + "/${name}.md"
        );
    }
  ) subagentProfiles;
  settings = pkgs.writeText "pi-settings.json" (
    builtins.toJSON {
      defaultProvider = "openai-codex";
      defaultModel = "gpt-6.2-sol";
      defaultThinkingLevel = "medium";
      theme = "zenwritten";
      quietStartup = true;
      hideThinkingBlock = true;
      showHardwareCursor = true;
      collapseChangelog = true;
      packages = [
        "npm:@tintinweb/pi-subagents@0.22.0"
        "npm:pi-web-access@0.44.0"
        "git:github.com/earendil-works/pi-claude-code@d5b5e04c314d3452d357174d16d10dda34daa2d2"
      ];
    }
  );
in
{
  options.agents.pi.mcpServers = lib.mkOption {
    type = lib.types.attrsOf lib.types.anything;
    default = { };
    description = "Pi MCP servers.";
  };

  config.home.file = {
    ".pi/agent/AGENTS.md".text = builtins.readFile ./AGENTS.md + builtins.readFile ./pi/AGENTS.md;
    ".pi/agent/themes/zenwritten.json".source = ./pi/themes/zenwritten.json;
    ".pi/agent/extensions/ask-user.ts".source = ./pi/ask-user.ts;
    ".pi/agent/extensions/jj-footer.ts".source = ./pi/jj-footer.ts;
    ".pi/agent/extensions/quota.ts".source = import ./pi/quota { inherit pkgs; };
    ".pi/agent/mcp.json".text = builtins.toJSON { inherit (config.agents.pi) mcpServers; };
    ".pi/agent/skills/development".source = ./pi/skills/development;
    ".pi/agent/skills/oyo".source = ./pi/skills/oyo;
    ".pi/agent/skills/playbook".source = ./pi/skills/playbook;
    ".pi/agent/subagents.json".text = builtins.toJSON subagentSettings;
    ".pi/agent/subagent-extensions/command-guards.ts".source = ./pi/command-guards.ts;
  }
  // subagentFiles
  // lib.optionalAttrs pkgs.stdenv.isDarwin {
    ".pi/agent/extensions/oyo-feedback.ts".source = ./pi/oyo-feedback.ts;
    ".pi/agent/skills/agent-browser".source = ./pi/skills/agent-browser;
  };

  # Pi also writes runtime preferences and state to this file.
  config.home.activation.piSettings = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    settings_file=${lib.escapeShellArg "${config.home.homeDirectory}/.pi/agent/settings.json"}
    if [[ ! -v DRY_RUN ]]; then
      (
        set -e
        mkdir -p "$(dirname "$settings_file")"
        existing="$settings_file"
        [[ -e "$existing" ]] || existing=/dev/null
        tmp="$(mktemp "$settings_file.XXXXXX")"
        trap 'rm -f -- "$tmp"' EXIT
        ${lib.getExe pkgs.jq} -s '
          if length == 0 or .[0] == null or (.[0] | type) != "object" then
            error("expected Pi settings JSON objects")
          else
            (if length == 1 then {} else .[0] end | del(.subagents)) + .[-1]
          end
        ' "$existing" ${settings} > "$tmp"
        mv -f -- "$tmp" "$settings_file"
      )
    fi
  '';
}
