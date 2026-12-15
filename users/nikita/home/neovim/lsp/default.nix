{
  config,
  lib,
  pkgs,
  ...
}:
let
  enabledServers = lib.pipe config.programs.nixvim.lsp.servers [
    (lib.filterAttrs (name: server: name != "*" && server.enable))
    builtins.attrNames
  ];
  luaList = lib.concatMapStringsSep ", " (n: ''"${n}"'') enabledServers;
in
{
  imports = lib.mapAttrsToList (name: _: ./. + "/${name}") (
    lib.filterAttrs (
      name: type: type == "regular" && lib.hasSuffix ".nix" name && name != "default.nix"
    ) (builtins.readDir ./.)
  );

  # nvim-lspconfig only ships default configs (cmd/root_markers/filetypes) for
  # `vim.lsp.config`; enabling happens per server below via `vim.lsp.enable`.
  programs.nixvim.plugins.lspconfig = {
    enable = true;
    # These root_dir functions bypass root_markers; preserve their precedence.
    package = pkgs.vimPlugins.nvim-lspconfig.overrideAttrs (old: {
      postPatch = (old.postPatch or "") + ''
        substituteInPlace lsp/{eslint,svelte,ts_ls}.lua \
          --replace-fail "{ '.git' }" "{ '.git', '.jj' }"
        substituteInPlace lsp/gopls.lua \
          --replace-fail "vim.fs.root(fname, '.git')" "vim.fs.root(fname, { '.git', '.jj' })"
        substituteInPlace lsp/rust_analyzer.lua \
          --replace-fail "vim.fs.find('.git'," "vim.fs.find({ '.git', '.jj' },"
      '';
    });
  };

  # Mirror declarative .git markers at the same priority after server setup.
  programs.nixvim.extraConfigLuaPost = ''
    do
      local function mirror(markers)
        local out = {}
        for _, m in ipairs(markers) do
          if type(m) == "table" then
            out[#out + 1] = mirror(m)
          else
            out[#out + 1] = m
            if m == ".git" then out[#out + 1] = ".jj" end
          end
        end
        return out
      end

      for _, name in ipairs({ ${luaList} }) do
        local markers = (vim.lsp.config[name] or {}).root_markers
        if markers ~= nil then
          vim.lsp.config(name, { root_markers = mirror(markers) })
        end
      end
    end
  '';
}
