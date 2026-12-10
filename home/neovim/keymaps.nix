_:
let
  key = mode: k: action: {
    inherit mode action;
    key = k;
    options.silent = true;
  };
  raw = mode: k: action: {
    inherit mode;
    key = k;
    action.__raw = action;
    options.silent = true;
  };
in
{
  programs.nixvim.extraConfigLua = builtins.readFile ./rex-navigator.lua;

  programs.nixvim.keymaps = [
    # trouble
    (key "n" "<space>q" "<cmd>Trouble diagnostics toggle<CR>")

    # mini.pick
    # mini.pick knows rg/fd/git only. A jj workspace has no .git, so the git
    # tool dies there. `jj file list .` matches the git tool's output: scoped to
    # cwd, hidden files included.
    (raw "n" "<C-p>" ''
      function()
        local pick = require("mini.pick")
        if vim.fs.root(vim.fn.getcwd(), ".jj") ~= nil then
          pick.builtin.cli(
            { command = { "jj", "file", "list", "." } },
            { source = { name = "Files (jj)" } }
          )
        elseif vim.fs.root(vim.fn.getcwd(), ".git") ~= nil then
          pick.builtin.files({ tool = "git" })
        else
          pick.builtin.files()
        end
      end
    '')
    # no `jj grep`; rg honours .gitignore with no .git present
    (raw "n" "<C-g>" ''function() require("mini.pick").builtin.grep_live({ tool = "rg" }) end'')

    # aerial
    (key "n" "<leader>tt" "<cmd>AerialToggle<CR>")

    # lsp
    (key "n" "gd" "<cmd>lua vim.lsp.buf.definition()<CR>")

    # conform
    (raw "n" "<space>f" ''function() require("conform").format() end'')

    # neotree
    (key "n" "<leader>o" ":Neotree toggle<CR>")
    (key "n" "<leader>O" ":Neotree reveal<CR>")

    # split tab vertically and horizontally
    (raw "n" "<leader>v" "vim.cmd.vsp")
    (raw "n" "<leader>s" "vim.cmd.sp")

    # Move lines around (macOS <A-j> = ˚ <A-k> = ∆)
    (key "n" "∆" ":m+<CR>==")
    (key "n" "˚" ":m-2<CR>==")
    (key "i" "∆" "<Esc>:m .+1<CR>==gi")
    (key "i" "˚" "<Esc>:m .-2<CR>==gi")
    (key "v" "∆" ":m'>+<CR>gv=gv")
    (key "v" "˚" ":m'<-2<CR>gv=gv")

    # Double ESC to unhilight search
    (key "n" "<Esc><Esc>" "<Esc>:nohlsearch<CR><Esc>")

    # Treat long lines as break lines (useful when moving around in them)
    (key "" "j" "gj")
    (key "" "k" "gk")

    # visual shifting (does not exit Visual mode)
    (key "v" "<" "<gv")
    (key "v" ">" ">gv")

    # visual shifting up and down
    (key "v" "J" ": m'>+1<CR>gv=gv")
    (key "v" "K" ": m'<-2<CR>gv=gv")
  ];
}
