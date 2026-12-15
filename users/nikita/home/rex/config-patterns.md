# Rex config patterns

[Rex documents `require` for loading Lua files beside `init.lua`](https://www.superlogical.com/rex/docs/customize/config#splitting-configuration). Several public configs use a small entrypoint:

- [LockeAG](https://github.com/LockeAG/rex-config/blob/dbfc912d1919c239ff21bf2452df94ceba9b2ecd/init.lua) requires sibling modules: `actions`, `projects`, `keys`, `prefix`.
- [Adrian Karlen](https://github.com/adriankarlen/dots/blob/42a4e7ba2f3f0b2db7f1d11ba82497500d692fb2/home/.config/rex/init.lua) uses `config.actions`, `config.sessions`, and `config.keys`; reusable code goes in `plugins/`.
- [Daniel Mulroy](https://github.com/dmmulroy/.dotfiles/blob/f54c514fb6599424b127be1d6e027cfa69d487f9/home/.config/rex/init.lua) requires a [namespaced module](https://github.com/dmmulroy/.dotfiles/blob/f54c514fb6599424b127be1d6e027cfa69d487f9/home/.config/rex/dmmulroy/init.lua) that loads actions before keymaps.

The split is optional: [nome](https://github.com/the-nix-way/nome/blob/abba40aee7489ded30fe777c066b13ba6179924e/home-manager/config/rex/init.lua) keeps its settings, actions, and bindings in one file. [Edmund Miller](https://github.com/edmundmiller/dotfiles/blob/85dc38696731dde9a395fad65650fa2ce040ad20/modules/shell/rex.nix#L27-L50) uses absolute `dofile` calls for Nix-supplied plugins.

Reusable plugins add a setup interface: [rex-layouts](https://github.com/brttbndr/rex-layouts/blob/main/README.md) exposes `require("rex-layouts").setup(...)`; [rex-presets](https://github.com/nicolaair/rex-presets/blob/main/README.md) adds its checkout to `package.path` when loaded from outside the config directory.

This config uses `require("process")` and a Mac-only `require("keymaps")` for local files. The packaged Neovim navigator loads from its absolute store path.

`rex config check` verified both `require` calls with separate symlinks for `init.lua`, `process.lua`, and `keymaps.lua`. A bare relative `dofile("process.lua")` did not find the sibling file when invoked from another directory.
