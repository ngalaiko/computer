{ ... }:
{
  imports = [
    ./brew.nix
    ./nix-paths.nix
  ];

  programs.fish.interactiveShellInit = "set --global prompt_host macbook";
}
