{ inputs, pkgs }:
let
  inherit (pkgs.stdenv.hostPlatform) system;
in
{
  inherit (pkgs.callPackage ./pimalaya.nix { }) calendula cardamum;
  dash0-cli = pkgs.callPackage ./dash0-cli { };
  inherit (inputs.encore.packages.${system})
    encore
    encore-alpha
    encore-beta
    encore-nightly
    ;
  leaf-reader = pkgs.callPackage ./leaf-reader { };
  neovim-bin = pkgs.callPackage ./neovim-bin { };
  obsidian-headless = pkgs.callPackage ./obsidian-headless { };
  pi-coding-agent = pkgs.callPackage ./pi-coding-agent { };
  piquota = pkgs.callPackage ./piquota { };
  rudolfs = pkgs.callPackage ./rudolfs { };
  stinkpot = inputs.stinkpot.packages.${system}.stinkpot;
  stripe-cli = pkgs.callPackage ./stripe-cli { };
  tangled-cli = pkgs.callPackage ./tangled-cli { };
  vault-sync = pkgs.callPackage ./vault-sync { };
  wherenow = pkgs.callPackage ./wherenow { };
}
