{
  lib,
  stdenv,
  fetchurl,
  autoPatchelfHook,
  alsa-lib,
}:
let
  version = "0.21.2";
  inherit (stdenv.hostPlatform) system isLinux;
  release = "https://github.com/DeepanshuMishraa/leaf";
  assets = {
    aarch64-darwin = {
      target = "aarch64-apple-darwin";
      hash = "sha256-E7BI/epu/fNNsanDGEFUTTL5Djb/oGIlJcaWybtP9Tg=";
    };
    x86_64-darwin = {
      target = "x86_64-apple-darwin";
      hash = "sha256-JSeuTKiodjZ/dSSmZrp9XvMx0+OKNfQNS47i+HwUS+4=";
    };
    aarch64-linux = {
      target = "aarch64-unknown-linux-gnu";
      hash = "sha256-ohq7Vsj4Io3vUuCBo9LVQeMBTWlfZX0Vwyql1i9bXXM=";
    };
    x86_64-linux = {
      target = "x86_64-unknown-linux-gnu";
      hash = "sha256-nRoTPGGku2m0g3217SLixxfEzayO1oe07hb1OM77V6c=";
    };
  };
  asset = assets.${system};
  piExtension = fetchurl {
    url = "https://raw.githubusercontent.com/DeepanshuMishraa/leaf/v${version}/integrations/pi/leaf-margin.ts";
    hash = "sha256-xeJl6a9vLt43Rrb3Mr/DGeGDxEknzV2xhJK07oCeXcI=";
  };
in
stdenv.mkDerivation {
  pname = "leaf-reader";
  inherit version;

  src = fetchurl {
    url = "${release}/releases/download/v${version}/leaf-${asset.target}.tar.gz";
    inherit (asset) hash;
  };

  sourceRoot = ".";
  nativeBuildInputs = lib.optionals isLinux [ autoPatchelfHook ];
  buildInputs = lib.optionals isLinux [
    alsa-lib
    stdenv.cc.cc.lib
  ];

  dontBuild = true;
  dontStrip = true;

  installPhase = ''
    runHook preInstall
    install -Dm755 leaf "$out/bin/leaf"
    install -Dm644 LICENSE "$out/share/licenses/leaf/LICENSE"
    install -Dm644 LICENSE.assimp "$out/share/licenses/leaf/LICENSE.assimp"
    mkdir -p "$out/share/leaf/pi"
    substitute "${piExtension}" "$out/share/leaf/pi/leaf-margin.ts" \
      --replace-fail __LEAF__ "$out/bin/leaf"
    runHook postInstall
  '';

  meta = {
    description = "Terminal document reader and review tool";
    homepage = release;
    license = lib.licenses.mit;
    mainProgram = "leaf";
    platforms = builtins.attrNames assets;
    sourceProvenance = with lib.sourceTypes; [
      binaryNativeCode
      fromSource
    ];
  };
}
