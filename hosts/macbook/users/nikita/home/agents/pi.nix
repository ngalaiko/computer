{ config, pkgs, ... }:
let
  claudeCode = pkgs.fetchFromGitHub {
    owner = "earendil-works";
    repo = "pi-claude-code";
    rev = "d5b5e04c314d3452d357174d16d10dda34daa2d2";
    hash = "sha256-86zfGr9YoM+I/PmWHDJb8AbcxhYC1m8aOeghJjvN414=";
  };
in
{
  agents.pi.skills.agent-browser = ./skills/agent-browser;
  home.packages = [ pkgs.unstable.agent-browser ];

  home.file.".pi/agent/extensions/pi-claude-code".source = claudeCode;
  # Rex starts children with --no-extensions.
  home.file.".pi/agent/rex-agents.json".text = builtins.toJSON {
    version = 1;
    maxConcurrent = 4;
    providerExtensions.claude-code = [ "${claudeCode}/src/index.ts" ];
  };

  home.file.".pi/agent/agent-browser.json".text = builtins.toJSON {
    executablePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    profile = "${config.home.homeDirectory}/Library/Application Support/Pi/Chrome";
    session = "pi-chrome";
    headed = true;
    idleTimeout = "0";
    args = "--restore-last-session";
  };
}
