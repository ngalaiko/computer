# Plan

Use the installed Rex and Jujutsu skills. Match the project to its Rex session with `rex whoami --json` and `rex ls --json`. Confirm with the operator if uncertain. Keep the coordinator and all dispatched tasks in one Rex session, each in its own tab. Pick a short project key. Rename the coordinator `rex session rename "$session" "$project-name"`.

Keep one plan at `~/.pi/agent/dispatch/<key>/plan.md`. Record the repository, coordinator Rex session and block IDs, native Pi session file (`$PI_SESSION_FILE`), JJ base and integrated tip. Unless the operator specifies a base, pin `trunk()` once with `jj log -r 'trunk()' --no-graph -T commit_id`. Use that commit as the initial integrated tip. Leave the source working copy alone.

Understand the code and tests. Use explorer floats for independent questions. For research, ask for evidence, tradeoffs and diagrams where useful. Research can end with a report instead of implementation.

Plan a stack of incremental commits, one numbered task per commit. Each should ship a coherent improvement with its tests and pass checks on its own. Specify the outcome, dependencies and how to prove it. Keep overlapping changes serial. Avoid both mechanical fragments and mega-diffs.

| ID  | Outcome                    | Needs | Evidence            | State          |
| --- | -------------------------- | ----- | ------------------- | -------------- |
| T1  | Parse existing tokens      | —     | Compatibility tests | Ready to start |
| T2  | Validate incoming requests | T1    | Rejection cases     | Waiting        |

Run `leaf plan --reply-to "$REX_BLOCK" "$plan"` from the coordinator. End the turn. Refine the plan from feedback. An approved plan or explicit dispatch instruction starts execution. Skip a second approval for a plan the operator already approved.

## Resume

Read the plan for this repository. Worker control belongs to the original Pi conversation, not the Rex session. If the session file differs, have the operator reopen it with `pi --session "$saved_file"` from the project directory. Refresh the coordinator’s Rex IDs there.

Match `agent_status`, Rex task tabs and JJ workspaces to the plan. Reuse live workers. Resume a closed worker only if it still has work. Use `agent_resume` with a new instruction and record its new Rex IDs. Check the actual diff before repeating interrupted work.

Reconcile [pending integration](execution.md#integrate) before dispatch or cleanup. Compare the integration workspace’s `@-` with the recorded tips:

- Accepted tip: rerun unfinished checks. Do not advance twice.
- Previous tip: continue from the worker’s recorded change ID. If already committed, reuse that commit.
- Neither: inspect the stack and resolve the discrepancy first.

Without a pending change, `@-` should match the integrated tip.
