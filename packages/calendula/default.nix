{
  lib,
  fetchurl,
  installShellFiles,
  stdenvNoCC,
}:
let
  inherit (stdenvNoCC.hostPlatform) system;
  hashes = {
    aarch64-darwin = "sha256-DX6i7lQy+BHV0qNdQePwLfNgcBPsxpwqrr9MDfovCGc=";
    aarch64-linux = "sha256-UGbljmz7VXoUSbxo9lG+2eIlmVQjtwxnLWcMvbj8iew=";
    x86_64-darwin = "sha256-enIaw174jehHJIstTrwEbUJeU7C98vAf3jutDJoi6bM=";
    x86_64-linux = "sha256-5U0bkJ5RANirB0yE8wqSUsIuac4Gr4Xe+e+PXAduBHI=";
  };
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "calendula";
  version = "1.0.0";
  src = fetchurl {
    url = "https://github.com/pimalaya/calendula/releases/download/v${finalAttrs.version}/calendula.${system}.tgz";
    hash = hashes.${system};
  };

  sourceRoot = ".";
  nativeBuildInputs = [ installShellFiles ];
  dontStrip = true;
  installPhase = ''
    runHook preInstall
    install -Dm755 calendula "$out/bin/calendula"
    installManPage share/man/*.1.gz
    installShellCompletion share/completions/{calendula.bash,calendula.fish,_calendula}
    cp -R share/{doc,schemas} "$out/share/"
    runHook postInstall
  '';

  doInstallCheck = true;
  installCheckPhase = ''
    $out/bin/calendula --version
    $out/bin/calendula calendar list --help
    $out/bin/calendula event list --help
  '';

  meta = {
    homepage = "https://github.com/pimalaya/calendula";
    license = with lib.licenses; [
      asl20
      mit
    ];
    mainProgram = "calendula";
    platforms = builtins.attrNames hashes;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
})
