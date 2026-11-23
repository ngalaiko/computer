# Pi

Home Manager installs the theme, default settings, MCP configuration, footer and skills.
Apply Home Manager and restart Pi after changing this configuration.

When Pi needs an answer or approval to proceed, `ask_user` opens a native dialog.
Rex marks the tab as needing attention until the dialog closes.
For macOS banners while the tab is in the background, enable Rex’s **Show System Notifications** activity setting and allow notifications for Rex in macOS.

The footer shows quota pace with Nerd Font icons: sparkle for Claude, terminal for Codex.
For example, `5h+` means ahead of pace; `7d−` means behind.
On-pace and unavailable windows are omitted. It refreshes every two minutes.
`/usage` refreshes and shows percentages, pace deltas, and reset times.
`12pp ahead` means the percentage used is 12 points higher than the percentage elapsed.
It uses existing Claude Code and Pi/Codex logins. macOS may prompt for Keychain access.

- [`/skill:playbook`](skills/playbook/SKILL.md) is explicit-only. It adopts the current Rex tab for one task, uses JJ workspaces, and runs review, publication and cleanup through the native CLIs.
- [Development](skills/development/SKILL.md) puts long-running task processes in minimized floating Rex panes. Review views open in splits.
- [`/skill:oyo`](skills/oyo/SKILL.md) steers the Oyo diff beside Pi and delivers new or edited local comments automatically on macOS. `/oyo-feedback-stop` disconnects the review.
- `@tintinweb/pi-subagents` runs explorer, worker, small-worker, and reviewer roles in the background. Use `/agents` to inspect roles and runs. Give each writer a separate JJ workspace; read-only roles can inspect a stable snapshot. Subagents do not launch Rex splits.
