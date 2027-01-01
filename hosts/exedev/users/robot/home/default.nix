{ lib, ... }:
{
  home.stateVersion = "26.05";

  # Amp can skip guidance symlinked outside HOME when started from HOME.
  home.activation.robotGuidance = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    run install -Dm444 ${./agents/AGENTS.md} "$HOME/.config/AGENTS.md"
  '';

  home.file.".agents/skills" = {
    source = ./agents/skills;
    recursive = true;
  };
}
