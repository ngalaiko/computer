# Workspaces and Rex

## Setup

- Read `rex skill show`. Resolve the current `REX_SESSION` and `REX_BLOCK` through live inspection, and verify this Pi process and its full window ID. Adopt that tab and conversation, not the focused tab. If ownership is unclear, Rex is unavailable, or the tab has a different unfinished task, ask before proceeding. Keep the shared session and original Pi cwd.
- Choose a stable key, the intended PR base branch and a full base commit. Verify the base excludes unrelated working-copy changes. Reuse a matching task only after checking its recorded workspace, bookmark, repository and coordinator. Otherwise create a unique named workspace at an absolute path outside the source checkout using `jj workspace add --no-colocate --name "$name" -r "$base" "$workspace"`. Verify its root, name, base, and absence of `.git`, then create one `task/<key>` bookmark at the base.
- Keep one task note outside the repo at `~/.pi/agent/jj-workspaces/<key>-review.md`. Record source root, base branch and ID, workspace name/path, bookmark, and Rex session/window/block IDs and coordinator identity. Add temporary workspace and pane ownership, snapshot IDs, evidence, decisions and PR state as they become known. Check existing task records before claiming a tab. If resuming an older task, reconcile its existing records rather than creating another workspace or bookmark.
- Use absolute workspace paths for file tools and `cd "$workspace" && ...` for repository commands. Use the equivalent source-relative subdirectory if needed. Keep source/default untouched.

## Implementation

Use the main feature workspace for serial work, one writer at a time. Use a subagent only if the current harness provides one; otherwise work serially. A read-only reviewer may inspect a stable snapshot without a temporary workspace.

For independent parallel changes, pin a full base ID from the main workspace. Give each writing subagent a distinct temporary JJ workspace created with the command above at that base, an explicit absolute cwd and file scope, and a checkable brief. Keep overlapping writes or dependent work serial. The writer returns its base, tip, changed paths and evidence. It does not move the task bookmark, publish, or clean up.

Wait for writers to exit or be verified idle with no queued work. Review each complete base-to-tip delta against its brief. Compose accepted changes in the **main feature workspace**, using exact recorded revisions only, in dependency order. For a verified linear writer stack, `jj rebase -r '<writer-base>..<writer-tip>' -o <main-tip>` can transplant it; first verify the range contains only that writer's revisions. Resolve the rewritten tip by its recorded change ID, inspect the resulting stack, and use `jj new <composed-tip>` in the main workspace once its `@` is empty. Do not replace dirty main work or drop an unreviewed child delta. Check the combined diff and resolve conflicts in the main workspace. Record incorporated or explicitly discarded work before removing temporary workspaces; preserve unresolved work.

Run these checkpoints after implementing each slice, before starting the next. Run them on the full base-to-tip diff before handoff; reuse results only if they already cover that exact diff.

1. **Simplify.** Inspect the diff in a separate pass. Remove unnecessary changes, duplication and abstractions without changing intended behavior. Record what changed or why the diff stayed as-is.
2. **Test.** Run relevant checks on the simplified result and inspect the output. For bugs, show the regression check failing before the fix and passing after it. For consequential changes, exercise the real affected path and verify failure or rollback behavior where applicable. Record check results in the task note; missing acceptance evidence is not a pass.
3. **Review.** Give a fresh read-only reviewer the exact base and tip IDs, workspace path, brief and check results. Have them examine requirements, correctness, affected callers and test gaps; wait for their findings. If delegation is unavailable, perform the same review yourself and mark it as self-review. Record the review range and outcome in the task note, including a clean result.
4. **Resolve.** Fix verified findings and repeat the checkpoints on the revised diff, rerunning affected checks. After two failed approaches at the same gate, test the premise they share before a third. If a third review round still finds verified defects, stop and present the remaining issue and an alternative.

Keep the task history linear from the pinned base: one logical change per tested, bisectable commit. Squash fixes into the commit they correct with `jj squash --into <revision>`, even after publication. Give independent changes their own commits.

Pin the candidate for human review only after the task note records the completed checkpoints for the full diff. Verify linear commit order and absence of conflicts, then advance the task bookmark to the verified, described tip. Do not create a fresh `@` for handoff.

## Rex panes

Long-running task processes (servers, databases, workers and watchers) run in labeled, minimized floating panes in the adopted tab, without taking focus. Use the installed `development` skill for launch, readiness and shutdown. Record exact process, layer and block IDs, and verify the pane is minimized in the right window. If that cannot be done, report the blocker rather than launching a detached job or substituting a split. Tests, builds and one-off commands use ordinary tools.

Anything the operator is meant to inspect opens in a split beside Pi, using the verified Pi block as the anchor. Use a read-only viewer for files and reports; load the installed `oyo` skill for diffs. Record and verify each task-owned split. Preserve user-owned panes, the adopted Pi tab and the shared session.

## Pause and resume

On an explicit pause, stop new work and settle in-flight operations enough to know their outcome. Stop or verify idle all writers, account for queued work, and record pending full revision IDs for all task workspaces. If liveness or outcome is uncertain, record it and do not claim a stable snapshot. If Oyo is connected, stop its feedback binding using the `oyo` skill. Save the current phase, evidence, open decisions and first safe next action in the task note. Do not commit just to pause, publish, or tear down. A late result does not resume work.

On explicit continuation, reconcile the note with live Rex, JJ and PR state before editing. Use the `oyo` skill to rebind any resumed review. Do not adopt a task from another live owner, replay uncertain work, or treat evidence from a different snapshot as current.
