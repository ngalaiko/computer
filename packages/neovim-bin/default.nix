{
  lib,
  stdenvNoCC,
  fetchurl,
  neovim-unwrapped,
}:
let
  assets = {
    aarch64-darwin = {
      arch = "arm64";
      sha256 = "e7370c530d093f0e3091fb49a0251f541bfa2dcadc09f39acc78521e0f011c47";
    };
    x86_64-darwin = {
      arch = "x86_64";
      sha256 = "3762e9267659514fd361f3bed754be47ac28b416c4fa83098c88ff2a286eee79";
    };
  };
  asset = assets.${stdenvNoCC.hostPlatform.system};
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "neovim-bin";
  version = "0.13.0";
  src = fetchurl {
    url = "https://github.com/neovim/neovim/releases/download/v${finalAttrs.version}/nvim-macos-${asset.arch}.tar.gz";
    inherit (asset) sha256;
  };

  dontStrip = true;
  installPhase = ''
    runHook preInstall
    mkdir -p "$out"
    cp -R bin lib share "$out/"
    runHook postInstall
  '';

  # Nixpkgs' Neovim wrapper uses LuaJIT to build the plugin environment.
  passthru = { inherit (neovim-unwrapped) lua; };
  meta = neovim-unwrapped.meta // {
    platforms = builtins.attrNames assets;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
})
