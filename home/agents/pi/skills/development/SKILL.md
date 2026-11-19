---
name: development
description: Manage long-running local development services in collapsed floating Rex panes. Use when starting, restarting, or stopping web servers, databases, workers, or watchers; excludes tests and one-off scripts.
---

# Development processes

Run long-running local development components in collapsed (minimized) floating Rex panes with clear labels, one independently managed process per pane. This covers web servers, databases, workers, and persistent watchers. Run tests, builds, and one-off scripts through ordinary command tools; they do not require Rex panes. Keep service output and lifecycle in Rex. Keep containers and supervisors attached to their pane rather than daemonizing. Use neither tiled splits, new tabs, nor detached shell jobs as substitutes. If floating panes are unavailable, report the blocker and ask.

## Prepare

1. Read the `rex` skill and `rex skill show`. Inspect `rex api describe session.new_layer --json`, `rex api describe session.set_layer_state --json`, and the terminal flavor from `rex block types --json`; use the connected server's schema.
2. Resolve the target session and tab using the Rex skill. Default to Pi's own tab, not the app's focused tab. Get its full window ID from `rex block inspect "$REX_BLOCK" --json` (`.block.window_id`). Resolve missing or stale context through live inspection; ask if the target remains ambiguous.
3. Find the project's documented commands, working directory, environment, dependencies, and ports. Prefer its scripts and lockfile-selected tools. Verify the absolute working directory exists on the target host. Keep secrets out of labels and reports.
4. Inspect existing panes and process state before starting. Reuse a verified matching service; labels alone do not prove identity. Resolve port conflicts without killing unrelated processes. Start dependencies first.

## Launch

Set a concise block label naming project/task and role, for example `checkout: web :3000`, `checkout: worker`, or `checkout: postgres :5432`. Distinguish concurrent checkouts. Set the label at creation; leave the session and tab names unchanged.

Create the floating pane directly with `session.new_layer`, an explicit window ID, and `focus: false`. Keep completed output available with terminal option `exit.on_completion: false`. Pass the executable and arguments as an array; use `sh -c` only for shell syntax. Supply environment through the project's launcher or `env KEY=value COMMAND`; supply development-shell wrappers when required.

Example after resolving `session_id`, `window_id`, and `project_dir`; replace the label and command with the project's actual workload:

```sh
args=$(jq -n \
  --arg window "$window_id" \
  --arg cwd "$project_dir" \
  --arg label 'checkout: web :3000' \
  --argjson command '["npm", "run", "dev"]' \
  '{window_id: $window, bounds: [0.1, 0.1, 0.8, 0.8], focus: false,
    layout: {block: {flavor: "com.superlogical.terminal.shell", label: $label,
      options: {cwd: $cwd, command: $command, exit: {on_completion: false}}}}}') || exit
created=$(rex api call -s "$session_id" session.new_layer "$args") || exit
layer_id=$(printf '%s' "$created" | jq -er '.layer_id') || exit
block_id=$(printf '%s' "$created" | jq -er '.block_ids[0]') || exit
state_args=$(jq -n --arg layer "$layer_id" \
  '{layer_id: $layer, state: "minimized", focus: false}') || exit
rex api call -s "$session_id" session.set_layer_state "$state_args"
```

Save the returned full `layer_id` and `block_ids[0]` alongside session, window, working directory, command, and role. Minimize immediately after creation. Inspect the session to confirm that exact block is in a floating layer with `state: "minimized"`, the intended label, and window. A minimization failure is a blocker, not a completed launch; report it. Capture output and check readiness while collapsed; restore only when the user asks. After a timeout, inspect before retrying: creation may have succeeded.

## Verify and manage

- Capture the exact pane with `rex capture -s "$session_id" -b "$block_id" --trim --unwrap`. Check process state with `rex block call -s "$session_id" -b "$block_id" process`.
- Require a readiness signal and a relevant health request or connection check. A live process alone is not readiness. Bound waits and report uncertainty.
- Report the pane label and verified URL or service status. Leave requested services running in collapsed panes and retain startup-failure output for diagnosis.
- To stop or restart, reverify the recorded block's ownership and process, send Control-C to that block, and confirm exit. Restart only after the old process releases its resources. Close only task-owned panes when cleanup is appropriate; preserve unrelated work. Avoid broad process-name or port-based kills.
