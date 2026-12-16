---
name: rex
description: Manage Rex sessions, tabs and panes. Start, restart or stop long-running local services. Run commands, capture output or control the Rex app.
---

Read `rex skill show` before Rex work. Follow its instructions and use
`rex COMMAND --help` for command details.

## Long-running services

Use the project's start command in a labeled, minimized floating pane. Run from the project directory. For example:

```sh
args=$(jq -cn --arg cwd "$PWD" '{label:"Web", cwd:$cwd, command:["npm","run","dev"]}')
rex do process_start -s "$REX_BLOCK" -b "$REX_BLOCK" --args "$args" --json
```

Keep the returned session and block IDs. Verify service readiness. Before stopping or restarting, confirm the block still belongs to the service you started. Close only that block.
