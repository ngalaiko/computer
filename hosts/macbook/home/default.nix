{ lib, pkgs, ... }:
{
  imports = [
    ./brew.nix
    ./docker.nix
    ./fonts
    ./jj.nix
    ./ledger.nix
    ./neovim.nix
    ./nix-paths.nix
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

  programs.fish.interactiveShellInit = "set --global prompt_host macbook";
}
