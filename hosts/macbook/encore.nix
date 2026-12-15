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

  home-manager.users.nikita.imports = [ ./users/nikita/home/encore.nix ];
}
