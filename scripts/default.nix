{ pkgs }:
{
  # In-place deploy: `nixos-rebuild switch` run on the box itself, which fetches
  # inputs from upstream and the binary cache directly instead of through the
  # (often relayed) tailnet link. A local checkout is copied over once as a
  # flake source.
  #   DEPLOY_NODE   tailnet node / ssh host   (default: exedev)
  #   DEPLOY_FLAKE  flake ref                 (default: . = the working tree)
  deploy = pkgs.writeShellApplication {
    name = "deploy";
    runtimeInputs = [
      pkgs.jq
      pkgs.openssh
    ];
    text = ''
      node="''${DEPLOY_NODE:-exedev}"
      ref="''${DEPLOY_FLAKE:-.}"
      # accept-new so a fresh runner (CI) trusts the tailnet host key on first sight.
      ssh_opts=(-o StrictHostKeyChecking=accept-new -o ConnectTimeout=20)
      export NIX_SSHOPTS="''${NIX_SSHOPTS:-''${ssh_opts[*]}}"

      case "$ref" in
        . | ./* | /* | path:* | git+file:*)
          ref="path:$(nix flake archive --json --to "ssh-ng://nikita@$node" "$ref" | jq -r .path)?dir=hosts/exedev"
          ;;
        *\?*) ref="$ref&dir=hosts/exedev" ;;
        *) ref="$ref?dir=hosts/exedev" ;;
      esac

      # shellcheck disable=SC2029 # $ref expands client-side, by design
      exec ssh "''${ssh_opts[@]}" "nikita@$node" \
        "sudo nixos-rebuild switch --flake '$ref#exedev'"
    '';
  };
}
