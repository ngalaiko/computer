# Pi

Home Manager installs the theme, default settings, MCP configuration and skills.
Apply Home Manager and restart Pi after changing this configuration.

- [`/skill:playbook`](skills/playbook/SKILL.md) is explicit-only. It adopts the current Rex tab for one task, uses JJ workspaces, and runs review, publication and cleanup through the native CLIs.
- [Development](skills/development/SKILL.md) puts long-running task processes in minimized floating Rex panes. Review views open in splits.
- Oyo feedback is read on demand; there is no background watcher or custom subagent manager. If the active harness has no subagent support, implement serially and report how review was done.
