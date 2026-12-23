# Execution

## Dispatch

Use absolute paths under `~/.pi/agent/dispatch/<key>/`. Create one integration workspace and one workspace per active writer. From the source repository:

```sh
jj workspace add --no-colocate --name "$key-$id" -r "$tip" "$workspace"
```

Set `id=integration` for the integration workspace. Start each worker at the current integrated commit, not the integration workspace’s empty working copy. Record that base. Give each task a short [handoff](prompts.md#handoff) in `handoffs/T1.md`.

Launch up to four independent writers, leaving capacity for reviews when needed. Example:

```json
{
  "profile": "worker",
  "placement": "tab",
  "name": "auth · T1 · Working",
  "cwd": "/absolute/path/to/T1",
  "model": "anthropic/claude-opus-5-5",
  "thinking": "medium",
  "task": "Implement T1 from /absolute/path/to/handoffs/T1.md. Test it. Leave changes in @ without staging, committing or pushing. Report results."
}
```

Use `agent_spawn` as above for every writer. Explorers and reviewers use the default float placement. The coordinator handles external tools and delegation.

Verify `rexSessionId` matches the coordinator and record the child ID, `rexWindowId`, `rexBlockId` and workspace in the plan. Rename the task tab by `rexWindowId` as state changes: `rex window rename "$window" "$key · $id · Ready"`. Leave the worker block label intact. Keep task services in the worker tab. Once the workspace exists, open Leaf on the right and record the viewer block ID:

```sh
rex split -s "$session" -b "$block" -c "$workspace" --split=right --focus=false --label "$id diff" --json -- leaf diff
```

If Leaf cannot read the non-colocated workspace, use the exported patch below instead.

## Review

When a worker finishes, inspect its change and test evidence. For each round:

1. Snapshot the worker workspace with `jj status`. Get the full tip with `jj log -r @ --no-graph -T commit_id`.
2. Spawn a fresh, read-only `reviewer` float with `model: "anthropic/claude-fable-5-1"` and high thinking. Give it the brief and exact base and tip for [adversarial review](prompts.md#adversarial-review). If Fable is unavailable, mark the task blocked and report it.
3. For major findings, send the evidence to the same worker with `agent_send` in followUp mode. Have it fix and retest, then repeat with a fresh reviewer. Proceed only when Fable reports no major issues.

Have the worker [simplify](prompts.md#simplification) the full diff, then [review names and inline documentation](prompts.md#api). If either pass changes the diff, rerun checks and Fable review. Repeat both passes only after major fixes.

## Operator review

Record the task, full base and reviewed tip IDs, and immutable patch path (e.g. `T1-<base>-<tip>.patch`). Close the previous Leaf viewer by its recorded block ID before opening the patch in the worker tab.

```sh
jj diff --git --from "$base" --to "$tip" > "$patch"
rex split -s "$session" -b "$block" --split=right --focus=false --label "$id diff" --json -- leaf diff --patch "$patch"
```

Record the new viewer block ID. Present a compact inbox in Pi: task, outcome, tests and open questions.

Whenever the operator asks to see a diff (e.g. “show T1”), use the Leaf skill. Record the displayed task, base and tip separately from the latest candidate. Run `leaf review --reply-to "$REX_BLOCK" --patch "$patch"` beside the coordinator and end the turn. Keep one review open at a time.

A Leaf verdict applies only to that displayed patch. “Accept T1” refers to the candidate last shown to the operator. Check the worker’s current parent and tip against those IDs. If either differs, present the new patch for approval instead. Send feedback to the same worker with `agent_send` in followUp mode. Route revisions through [review](#review) before presenting them again.

## Integrate

Record the approved task, base and tip. Get the worker’s [completion report](prompts.md#completion-report) outside the workspace. Integrate one change at a time. Follow the operator’s placement over the report. If the destination differs from the integrated tip, reconcile the stack and dependencies before proceeding. Confirm the worker is idle and still at the approved revision. Mark the task pending in the plan with its JJ change ID and previous integrated tip.

1. In the worker workspace, rebase onto the integrated tip if needed with `jj rebase -r @ -o "$integrated"`. Check conflicts and rerun affected tests. If `jj interdiff --from "$approved" --to @` shows edits or behavior changed, return the revised candidate to [review](#review).
2. Write the [commit message](prompts.md#commit) from the report. Run `jj commit -m "$message"` to leave the worker on an empty child. Record the full accepted commit ID from `@-`. Check `jj interdiff --from "$approved" --to @-` is empty before advancing. Return unexpected edits for review.
3. In the clean integration workspace, advance with `jj new "$accepted"`. Check the combined diff and tests. On failure keep the integration pending and dependents blocked. On success update the integrated tip, clear pending and unblock dependents.

## Cleanup

After integration, use `agent_status` to confirm the worker is idle before `agent_stop`. Leave active work alone. After shutdown, snapshot the worker workspace again. Its `@-` must be the accepted commit and `@` empty. Compare files on disk, including ignored files outside `.jj/`, against `jj file list`. Preserve the workspace and report any extra work or files.

For a clean task, close the task tab with `rex window close "$window"` if it still exists and contains only task panes. Run `jj workspace remove "$key-$id"` from the integration workspace. Keep the integration workspace and plan. Report the final tip, changes and checks.
