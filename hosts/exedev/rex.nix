{ inputs, ... }:
{
  imports = [ inputs.rex.nixosModules.default ];

  # Keep Rex private to the tailnet.
  networking.firewall.interfaces.tailscale0.allowedTCPPorts = [ 7297 ];

  services.rex.loginServer = {
    enable = true;
    accounts.nikita.principals = [ "tailscale:ngalaiko@github" ];
    extraListen = [ "tailnet://:7297" ];
    tailscaleServe = {
      enable = true;
      httpsPort = 8443;
    };
  };
}
