{
  lib,
  stdenvNoCC,
  fetchurl,
}:

let
  version = "1.10.0";
  releases = {
    aarch64-darwin = {
      arch = "arm64";
      hash = "sha256-9ismfD9aR7XPLFYPiDtZn1ML4XKeWjO030dp6bMrH48=";
    };
    x86_64-darwin = {
      arch = "x64";
      hash = "sha256-7wAhK7Y0f4HJwKsf3k0HupWP+yYHjgfmxiAqsZB/5OY=";
    };
  };
  release = releases.${stdenvNoCC.hostPlatform.system};
in
stdenvNoCC.mkDerivation {
  pname = "pi-coding-agent";
  inherit version;

  src = fetchurl {
    url = "https://github.com/earendil-works/pi/releases/download/v${version}/pi-darwin-${release.arch}.tar.gz";
    inherit (release) hash;
  };

  # Preserve the signed Bun executable and its adjacent runtime assets.
  dontFixup = true;
  installPhase = ''
    runHook preInstall
    mkdir -p "$out/bin" "$out/libexec/pi"
    cp -R . "$out/libexec/pi/"
    ln -s ../libexec/pi/pi "$out/bin/pi"
    runHook postInstall
  '';

  meta = {
    description = "Terminal coding agent";
    homepage = "https://github.com/earendil-works/pi";
    license = lib.licenses.mit;
    mainProgram = "pi";
    platforms = builtins.attrNames releases;
  };
}
