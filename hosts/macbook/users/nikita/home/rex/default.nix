{
  config,
  lib,
  pkgs,
  ...
}:
let
  # the app comes from outside nix; link its cli
  rex = "/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex";
in
{
  home.packages = [
    (pkgs.runCommand "rex" { } ''
      mkdir -p $out/bin
      ln -s "${rex}" $out/bin/rex
    '')
  ];

  xdg.configFile."rex/init.lua".text = ''
    ${builtins.readFile ./keymaps.lua}
    dofile("${pkgs.rex-navigator-nvim}/rex/navigator.lua").setup()
  '';

  targets.darwin.defaults."com.superlogical.rex"."Workspace.terminalStartupCommand" =
    "/etc/profiles/per-user/${config.home.username}/bin/fish";

  # rex does not watch init.lua
  home.activation.rexConfigReload = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    if [ -x "${rex}" ]; then
      run "${rex}" --autostart=false config reload || true
    fi
  '';
}
