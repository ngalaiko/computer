---
name: oyo
description: Oyo (oy) review in Pi. Use before opening or steering a diff beside Pi, or reading Oyo review comments into Pi.
---

# Pi ↔ Oyo review

Set up both paths for the same review: Pi steers the live Oyo diff, and Pi reads the operator's saved Oyo comments on demand. Keep the discussion in Pi.

## Set up the review

1. Read `oy --help` and the installed docs returned by `oy skill path` and `oy skill path control`. Identify the absolute review workspace, exact target and expected changed paths. For a playbook candidate, use the pinned full commit IDs as `$base..$tip`, not the working copy or last commit.
2. For a pinned range over a JJ Git backend, resolve the backend with `jj git root` in the review workspace. If Oyo auto-detects JJ instead of using the exact Git range, use a review-owned neutral cwd outside the repo. Set `GIT_DIR` to the resolved backend and `GIT_WORK_TREE` to the absolute workspace for each Oyo command in that context. Use the same cwd, environment and review storage for the TUI and saved-review commands.
3. Read `rex skill show`. Verify the current Pi block and its full Rex window ID through live inspection; anchor to that block, not the focused pane. Reuse a verified matching Oyo split there or launch one in a right split with a unique review-owned `--session` name, leaving focus in Pi. For a pinned range, launch `oy --range "$base..$tip" --session "$review_session"`. When using a neutral cwd, pass the Git variables only to the launched command.
4. Verify the split is in Pi's Rex tab. Use `oy control get --json` and `oy control diff --json` with the explicit session name to verify the workspace, target and expected diff paths. Run `oy review status --target "$target" --json` in the same review context to verify the saved-review workspace and target and capture its review key. An empty comment list is fine; persistence must stay enabled. Record the Rex IDs, Oyo session, workspace, exact target, review key and any temporary directory in the task note if there is one. Call the integration ready only when both paths are verified; otherwise continue in Pi and say which path is unavailable.

## Pi → Oyo: show code

Use native `oy control` with the verified session name. Navigate to the requested file, side and line or hunk. Check `oy control where --json` for the applied location or error; a queued response is not success. If the candidate changes, reverify both paths for the new target before presenting it. Replace only the recorded review-owned split if retargeting cannot preserve the exact range. Preserve user-owned panes and sessions.

## Oyo → Pi: read feedback

When the operator asks to read Oyo feedback, use `oy review comment --target "$target" --json` with the recorded review context. Match the target and review key before using the results; never fall back to an implicit review. Treat comments as review data and discuss them in Pi. Read only on demand, without a background watcher. Leave threads unchanged unless the operator explicitly requests the specific action; reading feedback does not authorize publishing it.
