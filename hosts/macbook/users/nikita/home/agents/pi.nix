{ config, pkgs, ... }:
{
  agents.pi.skills.agent-browser = ./skills/agent-browser;
  home.packages = [ pkgs.unstable.agent-browser ];

  home.file.".pi/agent/agent-browser.json".text = builtins.toJSON {
    executablePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    profile = "${config.home.homeDirectory}/Library/Application Support/Pi/Chrome";
    session = "pi-chrome";
    headed = true;
    idleTimeout = "0";
    args = "--restore-last-session";
  };
}
