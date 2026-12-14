{ pkgs, ... }:
let
  # TODO: Drop the backport once nixpkgs-unstable ships Pi 1.10.0 or newer.
  pi-coding-agent = pkgs.unstable.pi-coding-agent.override {
    buildNpmPackage =
      attrs:
      pkgs.unstable.buildNpmPackage (
        finalAttrs:
        attrs finalAttrs
        // {
          version = "1.10.0";
          src = pkgs.unstable.fetchFromGitHub {
            owner = "earendil-works";
            repo = "pi";
            tag = "v${finalAttrs.version}";
            hash = "sha256-ip/MzyjVi29f2MoYCYYPIN3UpeUmAElD2U7D/h5A6KE=";
          };
          npmDepsHash = "sha256-Y9cQ9Ow4hC/nY7fxpDziEPU3BNVZXsWXYHvYQGI7X30=";
          modelData = pkgs.unstable.fetchurl {
            url = "https://registry.npmjs.org/@earendil-works/pi-ai/-/pi-ai-${finalAttrs.version}.tgz";
            hash = "sha256-9CBEAIPUAZ6VfrqoytZ9gYc8ZmIy8Ii5vE3UrlWNfBE=";
          };
        }
      );
  };
in
{
  home.packages = with pkgs; [
    # brew-style g-prefixed, so BSD userland stays the default
    coreutils-prefixed
    bun
    dive
    # QMK CLI + full AVR/ARM firmware toolchain, all prebuilt in the binary
    # cache (Homebrew's qmk source-builds ancient gcc@8 from extra taps).
    qmk
    # amp releases often; unstable for a fresher build (cf. claude-code).
    pkgs.unstable.amp-cli
    pkgs.unstable.agent-browser
    pi-coding-agent
  ];

  programs.claude-code = {
    enable = true;
    # claude-code releases often; pin to unstable for a fresher build (cf. amp-cli).
    package = pkgs.unstable.claude-code;
  };

  programs.codex = {
    enable = true;
    # codex releases often; unstable for a fresher build (cf. claude-code).
    package = pkgs.unstable.codex;
  };
}
