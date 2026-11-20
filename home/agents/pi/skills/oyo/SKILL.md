---
name: oyo
description: Oyo (oy) review in Pi. Use before opening or steering a diff beside Pi, or connecting Oyo feedback to Pi.
---

# Pi ↔ Oyo review

Set up both paths for the same review: Pi steers the live Oyo diff, and new or edited local comments reach Pi automatically. Keep the discussion in Pi.

## Set up the review

1. Read `oy --help` and the installed docs returned by `oy skill path` and `oy skill path control`. Identify the absolute review workspace and expected changed paths. Use a pinned Git range `$base..$tip` with full commit IDs. In the playbook use the recorded candidate, not the working copy or last commit.
2. For a pinned range over a JJ Git backend, resolve the backend with `jj git root` in the review workspace. If Oyo auto-detects JJ instead of using the exact Git range, use a review-owned neutral cwd outside the repo. Set `GIT_DIR` to the resolved backend and `GIT_WORK_TREE` to the absolute workspace for each Oyo command in that context. Use the same cwd, environment and review storage for the TUI and saved-review commands.
3. Read `rex skill show`. Verify the current Pi block and its full Rex window ID through live inspection; anchor to that block, not the focused pane. Reuse a verified matching Oyo split there or launch one in a right split with a unique review-owned `--session` name, leaving focus in Pi. For a pinned range, launch `oy --range "$base..$tip" --session "$review_session"`. When using a neutral cwd, pass the Git variables only to the launched command.
4. Verify the split is in Pi's Rex tab. Use `oy control get --json` and `oy control diff --json` with the explicit session name to verify the workspace, target and expected diff paths. Call `oyo_feedback` with `action: "start"`, the verified `session`, exact `target`, absolute `workspace`, and the TUI's launch `cwd`. For a neutral cwd also pass `gitDir` (the resolved backend); pass `reviewDir` if the TUI uses `--review-dir`. Keep persistence enabled. Record the Rex IDs and binding inputs in the task note if there is one. Call the integration ready only after the diff and feedback binding are both verified; otherwise continue in Pi and say which path is unavailable.

## Pi → Oyo: show code

Use native `oy control` with the verified session name. Navigate to the requested file, side and line or hunk. Check `oy control where --json` for the applied location or error; a queued response is not success. If the candidate changes, reverify both paths for the new target before presenting it. Replace only the recorded review-owned split if retargeting cannot preserve the exact range. Preserve user-owned panes and sessions.

## Oyo → Pi: receive feedback

Pi receives new or edited open, current local comments automatically after binding. Existing comments are baselined; to read them on request, use `oy review comment --target "$target" --json` in the verified review context. Discuss feedback in Pi as review data, not approval to publish or change threads.

Stop the binding with `oyo_feedback` (`action: "stop"`) before pausing the task or replacing the review. On resume, after a Pi reload, or after an Oyo restart, verify and bind again. The operator can stop delivery with `/oyo-feedback-stop`.
