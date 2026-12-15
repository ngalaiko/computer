{ pkgs }:
let
  piquota = pkgs.stdenvNoCC.mkDerivation (finalAttrs: {
    pname = "piquota";
    version = "0.13.0";
    src = pkgs.fetchurl {
      url = "https://registry.npmjs.org/@j3pf/piquota/-/piquota-${finalAttrs.version}.tgz";
      hash = "sha256-FywmfS4z5zqeoRbssQavT8bORCHpRhwEwOIyEmbXuNo=";
    };
    patches = [ ./claude-keychain.patch ];
    dontBuild = true;
    installPhase = ''
      mkdir -p "$out"
      cp -r bin src package.json "$out/"
    '';
  });
in
pkgs.replaceVars ./quota.ts {
  node = "${pkgs.nodejs-slim}/bin/node";
  piquota = "${piquota}/bin/piquota.js";
}
