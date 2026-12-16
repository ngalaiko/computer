{ stdenvNoCC, fetchurl }:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "piquota";
  version = "0.13.0";
  src = fetchurl {
    url = "https://registry.npmjs.org/@j3pf/piquota/-/piquota-${finalAttrs.version}.tgz";
    hash = "sha256-FywmfS4z5zqeoRbssQavT8bORCHpRhwEwOIyEmbXuNo=";
  };
  dontBuild = true;
  installPhase = ''
    runHook preInstall
    mkdir -p "$out"
    cp -r bin src package.json "$out/"
    runHook postInstall
  '';
})
