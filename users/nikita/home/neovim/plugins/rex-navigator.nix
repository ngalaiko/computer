{ inputs, pkgs, ... }:
{
  programs.nixvim = {
    extraPlugins = [
      (pkgs.vimUtils.buildVimPlugin {
        pname = "rex-navigator.nvim";
        version = "0.1.1";
        src = inputs.rex-navigator-nvim;
      })
    ];
    extraConfigLua = ''
      local navigator = require("rex-navigator")
      navigator.setup()
      if not navigator.source_block_id() then
        for key in ("hjkl"):gmatch(".") do
          vim.keymap.set("n", "<C-" .. key .. ">", "<Cmd>wincmd " .. key .. "<CR>", { silent = true })
        end
      end
    '';
  };
}
