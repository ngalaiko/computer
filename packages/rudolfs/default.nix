{
  lib,
  dockerTools,
  jq,
  stdenvNoCC,
}:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "rudolfs";
  version = "0.3.8";

  src = dockerTools.pullImage {
    imageName = "jasonwhite0/rudolfs";
    imageDigest = "sha256:ad9591c1109874ffb2e58ace9897cb20525a8856e0397eb724e959ef0bed5555";
    finalImageTag = finalAttrs.version;
    hash = "sha256-YvFTVupM80UH3ukOX2cSPEb18k01qWjm2AV+n1tcUig=";
  };

  # Upstream ships the static executable in the final image layer.
  dontUnpack = true;
  dontStrip = true;
  nativeBuildInputs = [ jq ];
  installPhase = ''
    runHook preInstall
    layer=$(tar -xOf "$src" manifest.json | jq -er '.[0].Layers[-1]')
    tar -xOf "$src" "$layer" | tar -xf - rudolfs
    install -Dm755 rudolfs "$out/bin/rudolfs"
    runHook postInstall
  '';

  meta = {
    mainProgram = "rudolfs";
    platforms = [ "x86_64-linux" ];
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
})
