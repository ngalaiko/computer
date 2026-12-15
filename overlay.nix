# Repo packages, plus `pkgs.unstable`: one nixpkgs-unstable instance that shares
# the host's nixpkgs config (unfree allowances included).
{ inputs }:
final: prev: {
  unstable = import inputs.nixpkgs-unstable {
    inherit (final.stdenv.hostPlatform) system;
    inherit (prev) config;
  };

  assistant-calendar = final.callPackage ./packages/assistant-calendar { };
  leaf-reader = final.callPackage ./packages/leaf-reader { };
  obsidian-headless = final.callPackage ./packages/obsidian-headless { };
  rex-navigator-nvim = final.callPackage ./packages/rex-navigator-nvim { };
  vault-sync = final.callPackage ./packages/vault-sync { };
  wherenow = final.callPackage ./packages/wherenow { };
}
