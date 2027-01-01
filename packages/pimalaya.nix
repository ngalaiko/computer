{
  lib,
  fetchurl,
  installShellFiles,
  stdenvNoCC,
}:
let
  inherit (stdenvNoCC.hostPlatform) system;
  package =
    {
      pname,
      version,
      hashes,
      checks,
    }:
    stdenvNoCC.mkDerivation (finalAttrs: {
      inherit pname version;
      src = fetchurl {
        url = "https://github.com/pimalaya/${pname}/releases/download/v${finalAttrs.version}/${pname}.${system}.tgz";
        hash = hashes.${system};
      };

      sourceRoot = ".";
      nativeBuildInputs = [ installShellFiles ];
      dontStrip = true;
      installPhase = ''
        runHook preInstall
        install -Dm755 ${pname} "$out/bin/${pname}"
        installManPage share/man/*.1.gz
        installShellCompletion share/completions/{${pname}.bash,${pname}.fish,_${pname}}
        cp -R share/{doc,schemas} "$out/share/"
        runHook postInstall
      '';

      doInstallCheck = true;
      installCheckPhase = ''
        $out/bin/${pname} --version
        ${checks}
      '';

      meta = {
        homepage = "https://github.com/pimalaya/${pname}";
        license = with lib.licenses; [
          asl20
          mit
        ];
        mainProgram = pname;
        platforms = builtins.attrNames hashes;
        sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
      };
    });
in
{
  calendula = package {
    pname = "calendula";
    version = "1.0.0";
    hashes = {
      aarch64-darwin = "sha256-DX6i7lQy+BHV0qNdQePwLfNgcBPsxpwqrr9MDfovCGc=";
      aarch64-linux = "sha256-UGbljmz7VXoUSbxo9lG+2eIlmVQjtwxnLWcMvbj8iew=";
      x86_64-darwin = "sha256-enIaw174jehHJIstTrwEbUJeU7C98vAf3jutDJoi6bM=";
      x86_64-linux = "sha256-5U0bkJ5RANirB0yE8wqSUsIuac4Gr4Xe+e+PXAduBHI=";
    };
    checks = ''
      $out/bin/calendula calendar list --help
      $out/bin/calendula event list --help
    '';
  };

  cardamum = package {
    pname = "cardamum";
    version = "1.0.0";
    hashes = {
      aarch64-darwin = "sha256-u3HM0d7GOE83wJu0q/xBEqnaxsqla8RMIH3MMHlSUkw=";
      aarch64-linux = "sha256-0CK0e8hUbaVGqk7Evzyi0YOOYoQmjOnpGb9FxxJgWmo=";
      x86_64-darwin = "sha256-CR+YJU+DgGeQ3RuuSYSRsgwG3no460elNOJ0OqoB8DY=";
      x86_64-linux = "sha256-qFJdy7PNLho0xRLMTnPz/3L9jb01GBQgXm8AqZuP4SQ=";
    };
    checks = ''
      $out/bin/cardamum addressbook list --help
      $out/bin/cardamum card list --help
    '';
  };
}
