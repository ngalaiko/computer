{ inputs, pkgs }:
let
  inherit (pkgs.stdenv.hostPlatform) system;
in
{
  assistant-calendar = pkgs.callPackage ./assistant-calendar { };
  dash0-cli = pkgs.callPackage ./dash0-cli { };
  encore = inputs.encore.packages.${system}.encore-nightly.overrideAttrs {
    postInstall = ''
      ln -s encore-nightly "$out/bin/encore"
    '';
  };
  leaf-reader = pkgs.callPackage ./leaf-reader { };
  neovim-bin = pkgs.callPackage ./neovim-bin { };
  obsidian-headless = pkgs.callPackage ./obsidian-headless { };
  pi-coding-agent = pkgs.callPackage ./pi-coding-agent { };
  piquota = pkgs.callPackage ./piquota { };
  stinkpot = inputs.stinkpot.packages.${system}.stinkpot;
  stripe-cli = pkgs.callPackage ./stripe-cli { };
  vault-sync = pkgs.callPackage ./vault-sync { };
  wherenow = pkgs.callPackage ./wherenow { };
}
