{
  config,
  lib,
  pkgs,
  ...
}:
let
  inherit (config.services.ingress) domain publicPort;
  host = "lfs.${domain}";
  data = "/var/lib/rudolfs";
  address = "127.0.0.1:8087";
  socket = "/run/rudolfs.sock";
in
{
  users.groups.rudolfs.gid = 2004;
  users.users.rudolfs = {
    uid = 2004;
    group = "rudolfs";
    isSystemUser = true;
  };

  exedev.backup.paths = [
    data
    "/etc/rudolfs"
  ];

  # Rudolfs trusts its clients. Keep its TCP listener out of the host
  # namespace so other tenants cannot bypass Caddy authentication.
  systemd.services.rudolfs = {
    wantedBy = [ "multi-user.target" ];
    requires = [ "backup-restore.service" ];
    after = [ "backup-restore.service" ];
    serviceConfig = {
      User = "rudolfs";
      StateDirectory = "rudolfs";
      StateDirectoryMode = "0700";
      PrivateNetwork = true;
      ProtectSystem = "strict";
      ProtectHome = true;
      NoNewPrivileges = true;
      ExecStart = "${lib.getExe pkgs.rudolfs} --host ${address} local --path ${data}";
      Restart = "on-failure";
    };
  };

  systemd.sockets.rudolfs-proxy = {
    wantedBy = [ "sockets.target" ];
    socketConfig = {
      ListenStream = socket;
      SocketUser = "caddy";
      SocketMode = "0600";
    };
  };

  systemd.services.rudolfs-proxy = {
    requires = [ "rudolfs.service" ];
    after = [ "rudolfs.service" ];
    unitConfig.JoinsNamespaceOf = "rudolfs.service";
    serviceConfig = {
      PrivateNetwork = true;
      DynamicUser = true;
      ExecStart = "${config.systemd.package}/lib/systemd/systemd-socket-proxyd ${address}";
    };
  };

  systemd.services.caddy.after = [ "backup-restore.service" ];
  services.caddy.extraConfig = ''
    http://${host}:${toString publicPort} {
      @website path /api/ngalaiko/galaiko.rocks/*
      @other not path /api/ngalaiko/galaiko.rocks/*
      basic_auth @website {
        import /etc/rudolfs/*.users
        import /etc/rudolfs/*.website
      }
      basic_auth @other {
        import /etc/rudolfs/*.users
      }
      header Cache-Control "no-store"
      reverse_proxy unix/${socket} {
        header_up X-Forwarded-Host ${host}
        header_up X-Forwarded-Proto https
      }
    }
  '';
}
