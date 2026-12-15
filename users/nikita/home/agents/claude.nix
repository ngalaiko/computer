{ lib, ... }:
let
  # Match direct Git at command position, not the Git subcommand of jj.
  sep = "(^|[;&|(`])[[:space:]]*";

  denyHook =
    pattern: reason:
    ''cmd=$(jq -r '.tool_input.command // ""'); if printf '%s' "$cmd" | grep -Eq '${pattern}'; then printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"${reason}"}}'; fi'';

  # never use git directly — steer to jujutsu
  neverGitHook = denyHook "${sep}git([[:space:]]|$)" "Blocked by no-git hook: never use git directly on this machine — use jujutsu (jj) instead (see ~/.config/AGENTS.md).";

  bashHook = command: statusMessage: {
    inherit command statusMessage;
    type = "command";
  };
in
{
  programs.claude-code = {
    enable = true;
    # hosts that want the CLI installed set their own package
    package = lib.mkDefault null;
    context = ./AGENTS.md;
    settings = {
      theme = "auto";
      enabledPlugins = {
        "mattpocock-skills@claude-plugins-official" = false;
      };
      hooks.PreToolUse = [
        {
          matcher = "Bash";
          hooks = [ (bashHook neverGitHook "Checking for git usage") ];
        }
      ];
    };
  };
}
