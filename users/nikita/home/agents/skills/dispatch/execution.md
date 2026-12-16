# Execution

## Dispatch

Use absolute paths under `~/.pi/agent/dispatch/<key>/`. Create one integration workspace and one workspace per active writer. From the source repository:

```sh
jj workspace add --no-colocate --name "$key-$id" -r "$tip" "$workspace"
```

Set `id=integration` for the integration workspace. Start each worker at the current integrated commit, not the integration workspace’s empty working copy. Record that base. Give each task a short [handoff](prompts.md) in `handoffs/T1.md`.

Launch up to four independent writers, leaving capacity for reviews when needed. Example:

```json
{
  "profile": "worker",
  "placement": "session",
  "name": "auth · T1 · Working",
  "cwd": "/absolute/path/to/T1",
  "thinking": "medium",
  "task": "Implement T1 from /absolute/path/to/handoffs/T1.md. Test it. Leave changes in @ and report results."
}
```

Use `agent_spawn`. Prefer Sol for implementation, high thinking for difficult tasks, and `small-worker` for mechanical edits. Explorers and reviewers use the default float placement. The coordinator handles external tools and delegation.

Record child ID, rexSessionId, rexBlockId and workspace in the plan. Rename task sessions by ID as state changes: `rex session rename "$session" "$key · $id · Ready"`. Leave the worker block label intact. Keep task services in the worker session. Results arrive automatically.

## Review

When a worker finishes, inspect its change and evidence. Snapshot with `jj status` in the worker workspace. Record the full tip from `jj log -r @ --no-graph -T commit_id`. Export each candidate to its own absolute patch path such as `T1-<tip>.patch`.

```sh
jj diff --git --from "$base" --to "$tip" > "$patch"
rex split -s "$session" -b "$block" --split=right --focus=false --label "$id diff" --json -- leaf diff --patch "$patch"
```

Use the worker’s Rex IDs for the split. Replace the previous task diff on revision rather than stacking viewers. Present a compact inbox in Pi: task, outcome, tests and open questions.

For “show T1”, run `leaf review --reply-to "$REX_BLOCK" --patch "$patch"` beside the coordinator and end the turn. Review one patch at a time so feedback has a clear target. Send requested changes to the worker with `agent_send` in followUp mode. The operator can also work directly in the task session. Refresh the snapshot after edits.

## Integrate

On Leaf approval or “accept T1”, give a fresh `reviewer` float the brief and exact base and tip for [adversarial review](prompts.md). Prefer `claude-code/claude-fable-5-1` when available, otherwise use the reviewer default. Resolve substantive findings with the worker and show the revised change.

Integrate one accepted change at a time. In the idle worker workspace, confirm @ still matches the reviewed tip. If the stack advanced, rebase with `jj rebase -r @ -o "$integrated"`. Check conflicts and rerun affected tests. Return changed behavior for review.

Describe the atomic change with `jj describe -m "$message"`. Record its full commit ID and change ID. In the clean integration workspace run `jj new "$accepted"` to advance onto it. Check the combined diff and tests. Update the plan and unblock dependents.

After successful integration, close the dedicated session with `agent_stop`. Forget the worker workspace with `jj workspace forget "$key-$id"` and remove its task directory. Keep the integration workspace and plan. Report the final tip, changes and checks.
