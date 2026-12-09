{
  inputs,
  lib,
  pkgs,
  ...
}:
{
  imports = [
    inputs.home-manager.darwinModules.home-manager
    ./keyboard.nix
    ./system.nix
    ./docker.nix
    ./homebrew.nix
  ];

  nixpkgs.hostPlatform = "aarch64-darwin";
  nixpkgs.overlays = [ (import ../../overlay.nix { inherit inputs; }) ];
  # Only these unfree packages, here and in pkgs.unstable.
  nixpkgs.config.allowUnfreePredicate =
    p:
    builtins.elem (lib.getName p) [
      "claude-code"
      "amp-cli"
    ];
  system.primaryUser = "nikita";
  system.stateVersion = 6;

  environment.systemPackages = [
    # nix-darwin needs mas on PATH to install masApps
    pkgs.mas
  ];

  users.users."nikita".home = "/Users/nikita";
  # bare `darwin-rebuild switch` builds the host flake, encore included.
  environment.etc."nix-darwin/flake.nix".source =
    "/Users/nikita/Developer/ngalaiko/computer/hosts/macbook/flake.nix";
  home-manager = {
    useGlobalPkgs = true;
    useUserPackages = true;
    backupFileExtension = "backup";
    extraSpecialArgs = { inherit inputs; };
    users."nikita".imports = [
      ../../home
      ./home
    ];
  };

  nix.settings = {
    experimental-features = [
      "nix-command"
      "flakes"
    ];
    trusted-users = [
      "root"
      "nikita"
    ];
    builders-use-substitutes = true;
  };

  nix.linux-builder.enable = false;

  programs.fish.enable = true;
}
