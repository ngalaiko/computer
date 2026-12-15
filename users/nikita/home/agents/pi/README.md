# Pi

Home Manager installs the theme, default settings, MCP configuration, footer and skills.
Apply Home Manager and restart Pi after changing this configuration.

`ask_user` shows choices, free-text questions, and approvals in the Pi pane. A choice prompt also accepts a typed answer.
Rex marks that tab as needing attention while Pi waits, without switching tabs.
For macOS banners, enable Rex’s **Show System Notifications** and allow Rex notifications in macOS.

The footer shows quota pace with Nerd Font icons: sparkle for Claude, terminal for Codex.
For example, `5h+` means ahead of pace; `7d−` means behind.
On-pace and unavailable windows are omitted. It refreshes every two minutes.
`/usage` refreshes and shows percentages, pace deltas, and reset times.
`12pp ahead` means the percentage used is 12 points higher than the percentage elapsed.
It uses existing Claude Code and Pi/Codex logins. macOS may prompt for Keychain access.

- [`/skill:playbook`](skills/playbook/SKILL.md) is explicit-only. It adopts the current Rex tab for one task, uses JJ workspaces, and runs review, publication and cleanup through the native CLIs.
- [Development](skills/development/SKILL.md) puts long-running task processes in minimized floating Rex panes. Review views open in splits.
- [`/skill:oyo`](skills/oyo/SKILL.md) steers the Oyo diff beside Pi and delivers new or edited local comments automatically on macOS. `/oyo-feedback-stop` disconnects the review.
- Ask Pi to review a Markdown plan or Git diff in Leaf. The review opens beside Pi in Rex, tmux, or Herdr; press `S` to send the verdict back. Home Manager installs the extension without `leaf agent setup`.

## Rex subagents

Pi exposes delegation only in a verified local Rex pane. It resolves the
session from `REX_BLOCK` through `rex whoami`; `REX_SESSION` is not required.
`agent_spawn` launches explorer, worker, small-worker, or reviewer as a native Pi
process in a minimized floating pane in the parent's tab. Pass the
absolute workspace path as `cwd`; pass `medium` or `high` as `thinking` for workers.
All profiles have the same local tools, including shell and file editing.
Explorers and reviewers are instructed to keep the workspace unchanged.
For parallel writes, give each writer a separate JJ workspace.

Results arrive automatically. Use `/agents` to list children and
`/agent-focus ID` to show one. Use `agent_status` to inspect results,
`agent_send` to steer or queue follow-up work, `agent_stop` to close a child,
and `agent_resume` to reopen a saved conversation. Idle panes close after ten
minutes; history stays in Pi.

Home Manager removes the managed Tintinweb package and role files on activation.
Existing Tintinweb runs are not migrated. Restart Pi after activation.
