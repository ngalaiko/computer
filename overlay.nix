# Repo packages, plus `pkgs.unstable`: one nixpkgs-unstable instance that shares
# the host's nixpkgs config (unfree allowances included).
{ inputs }:
final: prev:
import ./packages {
  inherit inputs;
  pkgs = final;
}
// {
  unstable = import inputs.nixpkgs-unstable {
    inherit (final.stdenv.hostPlatform) system;
    inherit (prev) config;
  };
}
