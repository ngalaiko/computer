{
  config,
  inputs,
  lib,
  ...
}:
{
  xdg.configFile = {
    "rex/init.lua".text = ''
      require("keymaps")
      dofile("${inputs.rex-navigator-nvim}/rex/navigator.lua").setup()
    '';
    "rex/keymaps.lua".source = ./keymaps.lua;
  };

  targets.darwin.defaults."com.superlogical.rex"."Workspace.terminalStartupCommand" =
    "/etc/profiles/per-user/${config.home.username}/bin/fish";

  # Rex does not watch init.lua.
  home.activation.rexConfigReload = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    if [[ -n "''${REX_BIN_DIR:-}" && -x "$REX_BIN_DIR/rex" ]]; then
      run "$REX_BIN_DIR/rex" --autostart=false config reload || true
    fi
  '';
}
