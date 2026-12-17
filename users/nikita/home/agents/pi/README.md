# Pi

Home Manager owns Pi's user settings. Configure settings, packages, and skills in [`pi.nix`](../pi.nix), then apply Home Manager and restart Pi. User instructions live in [`AGENTS.md`](../AGENTS.md); user skills live in `~/.agents/skills`.

`ask_user` shows choices, free-text questions, and approvals in the Pi pane. A choice prompt also accepts a typed answer.
Rex marks that tab as needing attention while Pi waits, without switching tabs.
For macOS banners, enable Rex’s **Show System Notifications** and allow Rex notifications in macOS.

`/fork-rex` opens and focuses a fork of the saved conversation in the Rex tab immediately to the right. Both tabs use the same working directory but have independent Pi histories.

The footer shows quota pace for Pi's OpenAI Codex provider.
For example, `5h+` means ahead of pace; `7d−` means behind.
On-pace and unavailable windows are omitted. It refreshes every two minutes.
`/usage` refreshes and shows percentages, pace deltas, and reset times.
`12pp ahead` means the percentage used is 12 points higher than the percentage elapsed.
It uses your Pi login; the Codex CLI is not required.

- [`/skill:dispatch`](../skills/dispatch/SKILL.md) coordinates local work from the current Rex session. Start Pi with `pi --model openai-codex/gpt-6.3-astra --thinking high` for planning. Approve the plan in Leaf, then use `show T1` or `accept T1`. Workers have separate tabs in the coordinator session and separate JJ workspaces. No publishing.
- Rex's `process_start` action runs dev services and subagents in minimized floating panes without taking focus. Panes close when the process exits, except on quick failure.
- Leaf opens plans and diffs beside Pi in Rex without blocking. Press `S` to send the verdict as a new Pi message.

## Rex subagents

Each [`subagents/*.md`](subagents) file defines one profile. The extension reads `~/.pi/agent/subagents` at startup. The filename sets the profile name, YAML frontmatter sets the options, and the body supplies the role prompt.

Pi exposes delegation only in a verified local Rex pane. It resolves the
session from `REX_BLOCK` through `rex whoami`; `REX_SESSION` is not required.
`agent_spawn` opens a fresh Pi in a minimized floating pane by default. `placement: "tab"` opens and selects a new tab in the parent session. `placement: "session"` creates a dedicated Rex session named after the task. `agent_status` returns `rexSessionId`, `rexWindowId` and `rexBlockId`. Omit `profile` to copy the parent's model, thinking level, and active built-in tools. The child uses the user instructions and its own workspace context, without copying conversation history, extension tools, or MCP servers.

Use explorer, worker, small-worker, or reviewer to select a named role. Pass an absolute `cwd` for another workspace and specify `thinking` for workers. Named roles have the full local tool set.
Explorers and reviewers are instructed to keep the workspace unchanged.
For parallel writes, give each writer a separate JJ workspace.

Results arrive automatically. Use `/agents` to list children and
`/agent-focus ID` to show one. Use `agent_status` to inspect results,
`agent_send` to steer or queue follow-up work, `agent_stop` to close a child,
and `agent_resume` to reopen a saved conversation. Idle floats close after ten minutes. Task tabs and dedicated sessions stay open until stopped. `agent_stop` closes the task tab or dedicated session, including its splits. `agent_resume` retains placement and Pi history.

Home Manager removes the managed Tintinweb package and role files on activation.
Existing Tintinweb runs are not migrated. Restart Pi after activation.
