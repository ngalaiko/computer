{ inputs, pkgs, ... }:
{
  imports = [ inputs.stinkpot.homeManagerModules.default ];

  programs.stinkpot = {
    enable = true;
    package = pkgs.stinkpot;
  };
}
