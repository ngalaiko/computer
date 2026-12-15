{ inputs, pkgs, ... }:
{
  programs.nixvim = {
    package = inputs.neovim-nixpkgs.legacyPackages.${pkgs.stdenv.hostPlatform.system}.neovim-unwrapped;

    # terraform tooling is mac-only; trivy alone is ~266M and unused remotely.
    lsp.servers.terraformls.enable = true;
    plugins.lint = {
      enable = true;
      lintersByFt = {
        terraform = [
          "tflint"
          "trivy"
        ];
        terraform-vars = [
          "tflint"
          "trivy"
        ];
      };
    };
    extraPackages = with pkgs; [
      tflint
      trivy
    ];
  };
}
