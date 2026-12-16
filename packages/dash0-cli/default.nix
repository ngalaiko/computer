{
  lib,
  fetchurl,
  installShellFiles,
  stdenvNoCC,
}:
let
  assets = {
    aarch64-darwin = {
      arch = "arm64";
      sha256 = "8b5fd940168f19f10a545c4c807f1ed5c4c7f927c9acbeca7a2dffb250014299";
    };
    x86_64-darwin = {
      arch = "amd64";
      sha256 = "2f1a4746f82bf0b462412c95c6935e307fb0b4fa0494d640c4666c14790363e7";
    };
  };
  asset = assets.${stdenvNoCC.hostPlatform.system};
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "dash0-cli";
  version = "1.28.0";
  src = fetchurl {
    url = "https://github.com/dash0hq/dash0-cli/releases/download/v${finalAttrs.version}/dash0_${finalAttrs.version}_macos_${asset.arch}.tar.gz";
    inherit (asset) sha256;
  };

  sourceRoot = ".";
  nativeBuildInputs = [ installShellFiles ];
  dontStrip = true;
  installPhase = ''
    runHook preInstall
    install -Dm755 dash0 "$out/bin/dash0"
    installShellCompletion completions/dash0.{bash,fish,zsh}
    runHook postInstall
  '';

  meta = {
    mainProgram = "dash0";
    platforms = builtins.attrNames assets;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
})
