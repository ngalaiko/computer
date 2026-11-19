{ lib, ... }:
{
  programs.codex = {
    enable = true;
    # hosts that want the CLI installed set their own package
    package = lib.mkDefault null;
    context = ./AGENTS.md;
    # Direct Git guard, matching the Claude Code hook in ./claude.nix.
    rules.agents = ''
      prefix_rule(
          pattern = ["git"],
          decision = "forbidden",
          justification = "never use git directly on this machine — use jujutsu (jj) instead (see ~/.codex/AGENTS.md)",
      )
    '';
  };
}
