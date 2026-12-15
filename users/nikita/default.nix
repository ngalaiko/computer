_: {
  home-manager.users.nikita.imports = [ ./home ];
  nix.settings.trusted-users = [ "nikita" ];
  programs.fish.enable = true;
}
