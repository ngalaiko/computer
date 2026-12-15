{
  description = "MacBook with Encore";

  inputs = {
    computer.url = "path:../..";
    neovim-nixpkgs.url = "github:NixOS/nixpkgs/5f1178b90b5309666214b87427e660107622870d";
    encore-agents-setup = {
      url = "git+ssh://git@github.com/encoredev/agents-setup";
      flake = false;
    };
  };

  outputs =
    {
      computer,
      encore-agents-setup,
      neovim-nixpkgs,
      ...
    }:
    {
      darwinConfigurations.macbook = computer.lib.macbookFor {
        extraInputs = { inherit encore-agents-setup neovim-nixpkgs; };
        extraModules = [ ./encore.nix ];
      };
    };
}
