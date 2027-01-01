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

The cloud runs NixOS with separate accounts for me and personal agents. Restic
backs up their homes and service credentials to Backblaze B2 every 15 minutes
and restores them on a fresh disk. Deployment applies the Nix configuration
in place over Tailscale SSH with `nix run .#deploy`. The server evaluates
`hosts/exedev`, which adds Rex using `/etc/nix/rex.netrc` restored from backup.

The root flake contains public base configurations and the bootstrap image.
CI needs neither Rex credentials nor access to Encore's private skills. Full
host configurations live in `hosts/macbook` and `hosts/exedev`; use those flakes
for machine rebuilds. After updating public inputs, refresh each host's pins
with `nix flake update --flake ./hosts/<host> computer`.

Restore errors leave the disk unmarked and backups disabled. Initialize a new
Restic repository explicitly before first boot; an initialized empty repository
is accepted.

Each account manages its own Caddy routes without root access under
`computer.galaiko.rocks`: `nikita`, `dasha` and `robot` (Amp). Where Now uses
`https://robot.computer.galaiko.rocks/wherenow/`. The base and wildcard DNS-only
CNAMEs point to `galaiko.exe.xyz`; `_acme-challenge.computer` delegates
certificate validation to exe.dev. It terminates TLS and forwards requests to
Caddy on port 8080. Applications handle authentication. The Tailscale node
remains `exedev` for SSH and Rex.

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
