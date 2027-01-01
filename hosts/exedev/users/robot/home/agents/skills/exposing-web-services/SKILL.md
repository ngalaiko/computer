---
name: exposing-web-services
description: Exposes an authorized local app or static site through this machine's per-user Caddy ingress. Use when asked to publish a preview, share a web page, or expose a service on the web.
compatibility: Requires the provisioned per-user Caddy ingress, curl, and a local backend.
---

# Exposing web services

Use the existing per-user ingress, not a new tunnel, deployment, or root proxy.
Work as the current Linux user. Their Caddyfile is `$HOME/.caddy/Caddyfile`,
their admin socket is `/run/ingress-$(id -un)/admin.sock`, and their public URL
is `https://$(id -un).computer.galaiko.rocks/`.

## Privacy first

The public ingress has no built-in authentication. Anyone with the URL can use
it. Before exposing anything, establish the intended audience and content.
Never serve a home directory, repository root, `.git`, ledger, vault, memory,
credentials, or backups. For a static page, export only approved public files
to a dedicated directory. Financial or personal content requires authentication;
if none is configured, explain the risk and arrange it before publishing.
Do not put credentials in the skill, URLs, command arguments, or tool output.

## Backend

Inspect existing processes and listening ports before choosing a free port.
Bind the backend to `127.0.0.1`, not every interface. Start it with the app's
existing workflow. For a simple public static directory, a named tmux session
can keep a server alive after the shell exits, for example:

```sh
tmux new-session -d -s demo 'python3 -m http.server 8090 --bind 127.0.0.1 --directory "$HOME/public/demo"'
curl --fail http://127.0.0.1:8090/
```

The directory, port, and session name are examples: confirm the actual values
and avoid duplicating an existing process. tmux is not reboot supervision.
Report that limitation instead of claiming a permanent deployment.

## Route

Read the current Caddyfile and preserve other routes. Keep its global options
and existing site port. Inside that site block, add a
route for the approved backend, retaining a fallback for unmatched requests:

```caddyfile
handle_path /demo/* {
    reverse_proxy 127.0.0.1:8090
}
handle {
    respond "not found" 404
}
```

Replace the initial catch-all placeholder when necessary; do not leave a
competing catch-all. The root proxy preserves the path, and `handle_path`
strips `/demo`, so an app needing asset links or redirects must support this
base path. Configure its public base URL or preserve the prefix if needed.

Validate before reloading as the current user; no sudo is required:

```sh
caddy validate --config "$HOME/.caddy/Caddyfile" --adapter caddyfile
caddy reload --config "$HOME/.caddy/Caddyfile" --adapter caddyfile \
  --address "unix//run/ingress-$(id -un)/admin.sock"
```

## Verify and report

Test the backend, then the combined local ingress path, for example
`curl -H "Host: $(id -un).computer.galaiko.rocks" http://127.0.0.1:8080/demo/`. Confirm the actual response and asset paths,
not just the status code. For authenticated content, test that an unauthenticated
request is denied. Do not expose private content as a way to test the route.

The public URL is `https://$(id -un).computer.galaiko.rocks/demo/`. Test that URL before claiming public access.
Inspect the rendered page when appearance matters. Return the URL, what was
published, its authentication status, and how long the backend will remain up.
Leave the requested server running; stop only processes owned by this task
when the user asks to remove the preview.
