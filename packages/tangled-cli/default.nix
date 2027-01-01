{
  lib,
  fetchurl,
  stdenvNoCC,
}:
let
  # https://tangled.org/tangled.org/core/tags/cli-v0.1.0
  assets = {
    x86_64-linux = {
      id = "3n4v6xkxfwsuy";
      sha256 = "944590f226f60447f89186feb1c06287eb1460843dacec5753e415081a0edb73";
    };
    aarch64-linux = {
      id = "3n4v7syfdoouy";
      sha256 = "cc41618920019cbf07015a110df54b426aeac981bb7c5809ea0c70e8da15ffd5";
    };
    aarch64-darwin = {
      id = "3n4v5mq5q5ouy";
      sha256 = "2b2beeee9e4baa629489e0c119ef4302f97780a86b3fe72af877f59b5f54a768";
    };
  };
  inherit (stdenvNoCC.hostPlatform) system;
  asset = assets.${system};
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "tangled-cli";
  version = "0.1.0";
  src = fetchurl {
    name = "tangled-v${finalAttrs.version}-${system}.tar.gz";
    url = "https://tangled.org/tangled.org/core/artifacts/${asset.id}";
    inherit (asset) sha256;
  };

  dontStrip = true;
  installPhase = ''
    runHook preInstall
    mkdir -p "$out"
    cp -R bin share "$out/"
    runHook postInstall
  '';

  meta = {
    mainProgram = "tangled";
    platforms = builtins.attrNames assets;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
})
