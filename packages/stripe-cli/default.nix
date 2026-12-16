{
  lib,
  stdenvNoCC,
  fetchurl,
}:
let
  assets = {
    aarch64-darwin = {
      arch = "arm64";
      sha256 = "a6c0a05840fcd329e44dcda959a1dcdd7a473516f20e8b670093570776c5b514";
    };
    x86_64-darwin = {
      arch = "x86_64";
      sha256 = "a6aa531950e1747efb18f78dde16064ee1f93d3067c406ab9d867b9c06f7ca81";
    };
  };
  asset = assets.${stdenvNoCC.hostPlatform.system};
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "stripe-cli";
  version = "1.55.15";
  src = fetchurl {
    url = "https://github.com/stripe/stripe-cli/releases/download/v${finalAttrs.version}/stripe_${finalAttrs.version}_mac-os_${asset.arch}.tar.gz";
    inherit (asset) sha256;
  };
  sourceRoot = ".";
  dontStrip = true;
  installPhase = ''
    runHook preInstall
    install -Dm755 stripe "$out/bin/stripe"
    runHook postInstall
  '';
  meta = {
    mainProgram = "stripe";
    platforms = builtins.attrNames assets;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
})
