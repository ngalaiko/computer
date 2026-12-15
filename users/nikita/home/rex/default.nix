{ lib, ... }:
{
  xdg.configFile = {
    "rex/init.lua".text = lib.mkBefore (builtins.readFile ./init.lua);
    "rex/process.lua".source = ./process.lua;
  };

  programs.fish.interactiveShellInit = lib.mkAfter ''
    if set -q REX_BIN_DIR
      fish_add_path --path --prepend --move "$REX_BIN_DIR"
    end
  '';
}
