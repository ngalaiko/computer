# Human review

## Human review

Review the full pinned base-to-tip diff on the task bookmark, not just `@` or the last commit. Keep that candidate stable during discussion. In Pi, load the installed `pr` skill and use its semantic change summary for the review handoff. Say where you want the operator to look and what, if anything, they need to decide. Keep detailed evidence in the task note and offer code drill-down for specifics. If acceptance checks fail or required evidence is missing, present the blockers as such, not as review-ready. Hold publication until the operator has reviewed the exact candidate and separately confirmed publication.

Export the pinned diff with `jj diff --git --from "$base" --to "$tip"` from the feature workspace to a task-owned patch. Run `leaf review --reply-to "$REX_BLOCK" --patch "$patch"` from Pi, using the verified Pi block and an absolute patch path. Record the review split and patch in the task note. End the turn after launch; `S` in Leaf submits the verdict to Pi.

On requested changes, return to the [implementation checkpoints](workspace.md#implementation) before showing the new candidate or asking to publish.
