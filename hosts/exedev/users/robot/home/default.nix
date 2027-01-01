_: {
  home.stateVersion = "26.05";

  xdg.configFile."AGENTS.md".source = ./agents/AGENTS.md;
  home.file.".agents/skills" = {
    source = ./agents/skills;
    recursive = true;
  };
}
