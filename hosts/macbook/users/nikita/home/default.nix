{ lib, pkgs, ... }:
{
  imports = [
    ./agents/pi.nix
    ./docker.nix
    ./fish
    ./fonts
    ./jj.nix
    ./ledger.nix
    ./neovim
    ./packages.nix
    ./rex
    ./ssh.nix
  ];

  home.file.".hushlogin".text = "";

  home.activation.markdownDefaultApp = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    if [[ -d /Applications/Obsidian.app ]]; then
      run ${pkgs.duti}/bin/duti -s md.obsidian net.daringfireball.markdown all
    fi
  '';
}
