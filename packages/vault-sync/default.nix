{
  lib,
  stdenv,
  python3,
  makeWrapper,
}:
# Stdlib-only exporters for Letterboxd and Discogs.
stdenv.mkDerivation {
  pname = "vault-sync";
  version = "0.1.0";
  src = ./.;
  nativeBuildInputs = [ makeWrapper ];

  doCheck = true;
  checkPhase = ''
    ${python3}/bin/python3 -m py_compile vaultlib.py letterboxd.py discogs.py
    ${python3}/bin/python3 -m unittest discover -p 'test_*.py'
  '';

  installPhase = ''
    mkdir -p $out/libexec $out/bin
    cp vaultlib.py letterboxd.py discogs.py $out/libexec/
    for s in letterboxd discogs; do
      makeWrapper ${python3}/bin/python3 $out/bin/vault-sync-$s \
        --add-flags $out/libexec/$s.py \
        --set PYTHONPATH $out/libexec
    done
  '';

  meta = {
    description = "Sync Letterboxd and Discogs into the Obsidian vault";
    mainProgram = "vault-sync-letterboxd";
    license = lib.licenses.mit;
  };
}
