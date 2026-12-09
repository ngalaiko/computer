{ config, pkgs, ... }:
let
  goPath = "${config.home.homeDirectory}/.local/share/go";
in
{
  programs.go = {
    enable = true;
    package = pkgs.go_1_27;
    env.GOPATH = goPath;
  };

  programs.fish.shellInit = ''
    fish_add_path --global --move --path "${goPath}/bin"
  '';
}
