---
name: agent-browser
description: Interact with websites, inspect rendered pages, fill forms, take screenshots, or test browser interfaces using the agent-browser CLI.
---

Read `agent-browser skills get core` before browser work. Use
`agent-browser skills get core --full` for command references and templates.
These instructions match the installed CLI version.

Use Pi's dedicated, persistent Google Chrome profile for every browser task.
Pass the trusted config on each browser command:

```bash
agent-browser --config "$HOME/.pi/agent/agent-browser.json" tab new <url>
agent-browser --config "$HOME/.pi/agent/agent-browser.json" snapshot -i
```

This config launches regular Chrome directly. If it fails, report the error
rather than attaching to everyday Chrome or downloading Chrome for Testing.

This setup replaces the CLI guide's per-task session and shutdown steps. Use
one browser task at a time; start in a new tab or select the tab the user asked
to use. Leave the browser running after the task. If sign-in is needed, ask the
user to sign in in this Chrome window and resume in the same tab. Take a new
snapshot after navigation or page changes before using element references.

For Electron apps or exploratory testing, find the relevant guide with
`agent-browser skills list` and load it with `agent-browser skills get <name>`.
