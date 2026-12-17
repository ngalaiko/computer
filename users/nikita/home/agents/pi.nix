{
  config,
  inputs,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.agents.pi;
  upstreamSkills = lib.genAttrs [
    "code-review"
    "codebase-design"
    "diagnosing-bugs"
    "research"
    "tdd"
  ] (name: lib.mkDefault "${inputs.mattpocock-skills}/skills/engineering/${name}");
  npm = pkgs.writeShellApplication {
    name = "npm";
    runtimeInputs = [ pkgs.nodejs ];
    text = ''exec ${pkgs.nodejs}/bin/npm "$@"'';
  };
  webAccessVersion = "0.44.0";
  webAccess = "npm:pi-web-access@${webAccessVersion}";
  settings = {
    defaultProvider = "openai-codex";
    defaultModel = "gpt-6.3-astra";
    defaultThinkingLevel = "medium";
    theme = "zenwritten";
    quietStartup = true;
    hideThinkingBlock = true;
    showHardwareCursor = true;
    collapseChangelog = true;
    npmCommand = [ (lib.getExe npm) ];
    packages = [ webAccess ];
    # Acknowledge changelogs for immutable settings.
    extensionChangelogVersions."{\"source\":${builtins.toJSON webAccess},\"scope\":\"user\"}" =
      webAccessVersion;
  }
  // lib.optionalAttrs (cfg.package != null) { lastChangelogVersion = cfg.package.version; };
in
{
  options.agents.pi = {
    package = lib.mkOption {
      type = lib.types.nullOr lib.types.package;
      default = null;
      description = "Pi package to install.";
    };
    skills = lib.mkOption {
      type = lib.types.attrsOf lib.types.path;
      default = { };
      description = "Pi user skills.";
    };
    mcpServers = lib.mkOption {
      type = lib.types.attrsOf lib.types.anything;
      default = { };
      description = "Pi MCP servers.";
    };
  };

  config.agents.pi.skills =
    upstreamSkills
    // {
      writing-for-agents = lib.mkDefault "${inputs.mattpocock-skills}/skills/productivity/writing-for-agents";
    }
    // lib.genAttrs [
      "dispatch"
      "jujutsu"
      "leaf"
      "pr"
      "rex"
    ] (name: ./skills + "/${name}");

  config.home.packages = [ pkgs.leaf-reader ] ++ lib.optional (cfg.package != null) cfg.package;

  config.xdg.configFile."leaf/config.toml".text = ''
    [diff]
    layout = "inline"
    wrap = true
  '';

  config.home.file = {
    ".pi/agent/settings.json".text = builtins.toJSON settings;
    ".pi/agent/AGENTS.md".source = ./AGENTS.md;
    ".pi/agent/themes/zenwritten.json".source = ./pi/themes/zenwritten.json;
    ".pi/agent/extensions/ask-user.ts".source = ./pi/ask-user.ts;
    ".pi/agent/extensions/fork-rex.ts".source = ./pi/fork-rex.ts;
    ".pi/agent/extensions/jj-footer.ts".source = ./pi/jj-footer.ts;
    ".pi/agent/extensions/quota.ts".source = import ./pi/quota { inherit pkgs; };
    ".pi/agent/mcp.json".text = builtins.toJSON { inherit (config.agents.pi) mcpServers; };
    ".pi/agent/extensions/rex-agents".source = ./pi/rex-agents;
    ".pi/agent/subagents".source = ./pi/subagents;
    ".pi/agent/subagent-extensions/command-guards.ts".source = ./pi/command-guards.ts;
  }
  // lib.mapAttrs' (
    name: source: lib.nameValuePair ".agents/skills/${name}" { inherit source; }
  ) cfg.skills;
}
