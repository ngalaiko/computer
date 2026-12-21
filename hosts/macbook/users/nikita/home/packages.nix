{ pkgs, ... }:
{
  agents.pi.package = pkgs.pi-coding-agent;

  home.packages = with pkgs; [
    # brew-style g-prefixed, so BSD userland stays the default
    coreutils-prefixed
    bun
    dive
    # QMK CLI + full AVR/ARM firmware toolchain, all prebuilt in the binary
    # cache (Homebrew's qmk source-builds ancient gcc@8 from extra taps).
    qmk
    # Both CLIs release often; use unstable.
    pkgs.unstable.amp-cli
    pkgs.unstable.claude-code
  ];
}
