# computer

My Mac and an [exe.dev](https://exe.dev) cloud machine, configured with Nix.

## Home Manager

[`users/nikita/home`](users/nikita/home) is Nikita's shared Home Manager config.
Each host's `users/nikita/home/` mirrors that layout and contains only overrides.
The `robot` and `dasha` accounts are local to [`hosts/exedev/users`](hosts/exedev/users).

## MacBook

My local workstation, managed with nix-darwin and Home Manager, with Homebrew
for Mac apps.

```sh
sudo darwin-rebuild switch --flake ./hosts/macbook#macbook
```

After the first switch, `sudo darwin-rebuild switch` is enough.

The MacBook flake adds Encore's private agent skills over SSH.

## exe.dev

Tangled is the source of truth. [Spindle](.tangled/workflows) checks `master`
and pull requests, and mirrors branches and tags to GitHub. GitHub Actions and
an image registry are not required. Deploy the checked `master` revision:

```sh
tangled pipeline trigger -r master --ref refs/heads/master -w deploy.yml -i TARGET=production
```

[Deployment](scripts/deploy.sh) sends the exact checkout over exe.dev SSH.
An existing `galaiko` is updated in place. If absent, Spindle creates a private
exeuntu VM, builds [a minimal NixOS generation](scripts/bootstrap.nix), and
restarts twice to hand off PID 1 and refresh the provider's SSH service. It
restores the latest `exedev` / `auto` Restic snapshot from B2 before evaluating
`hosts/exedev`, including the private Rex input. Public HTTPS is enabled only
after activation. Long builds run under systemd; repeat the same trigger to
reconnect after a CI timeout. For local updates only, `nix run .#deploy` uses
Tailscale SSH.

To rehearse without touching `galaiko`, use `TARGET=trial` instead. This creates
private `galaiko-test`, restores only Rex and LFS configuration without locking
the repository, activates the host with agents, backups and Tailscale disabled,
and checks it after reboot. Use `TARGET=cleanup-trial` to remove it.

### Spindle secrets

- `EXE_SSH_KEY_B64`: base64 of the dedicated exe.dev account SSH private key.
- `RESTIC_ENV_B64`: base64 of the root-only systemd environment file containing
  `RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `B2_ACCOUNT_ID` and `B2_ACCOUNT_KEY`.
- `GITHUB_MIRROR_KEY_B64`: base64 of the GitHub mirror deploy key.

Treat write access to this repo and its spindle as production access. Restic
backs up homes, LFS objects and service credentials every 15 minutes. Keep a
valid Rex netrc, Tailscale enrollment key and LFS credentials in the snapshot;
restore failures must be resolved before deploying. After updating public
inputs, refresh each host's pins with `nix flake update --flake ./hosts/<host> computer`.

Each account manages its own Caddy routes without root access under
`computer.galaiko.rocks`: `nikita`, `dasha` and `robot` (Amp). Where Now uses
`https://robot.computer.galaiko.rocks/wherenow/`. The base and wildcard DNS-only
CNAMEs point to `galaiko.exe.xyz`; `_acme-challenge.computer` delegates
certificate validation to exe.dev. It terminates TLS and forwards requests to
Caddy on port 8080. Applications handle authentication. The Tailscale node
remains `exedev` for SSH and Rex.

Rudolfs serves private Git LFS at `https://lfs.computer.galaiko.rocks/api/<org>/<repo>`.
Caddy authenticates against `username bcrypt-hash` entries in `/etc/rudolfs/*.users`;
the backend is reachable only through Caddy's private socket.

## Rex

I use [Rex](https://www.superlogical.com/rex/docs) and [Tailscale](https://tailscale.com) to
work seamlessly across both machines, with local and remote terminal sessions
in the same app.

## Agents

[Pi](users/nikita/home/agents/pi/README.md) is my default coding agent on the Mac.
[Amp](https://ampcode.com) runs personal agents on exe.dev.

## Obsidian

I sync my [Obsidian](https://obsidian.md) vault between machines with Obsidian Sync
and chat with it through Amp. Personal agents manage the vault; Where Now? saves
location updates, and background jobs import data from Discogs and Letterboxd.
