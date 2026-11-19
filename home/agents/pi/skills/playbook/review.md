# Human review

## Human review

Review the full pinned base-to-tip diff on the task bookmark, not just `@` or the last commit. Keep that candidate stable during discussion. In Pi, describe the change using [Semantic change summary](#semantic-change-summary). Say where you want the operator to look and what, if anything, they need to decide. Keep detailed evidence in the task note and offer code drill-down for specifics. If acceptance checks fail or required evidence is missing, present the blockers as such, not as review-ready. Hold publication until the operator has reviewed the exact candidate and separately confirmed publication.

## Semantic change summary

In both the Pi handoff and the PR, lead with a system-level overview. Classify changes by their effect, not by the files edited. Use only affected areas. Name each contract, schema, rule, or component and show what was added, removed, or changed:

- **APIs and events:** Name the endpoint or event. Separate schema changes from changes to behavior (errors, status codes, side effects, access). Identify affected consumers and breaking changes.
- **Database:** Name the tables, fields, and constraints that changed and what happens to existing rows.
- **Security:** State who can do what before and after, where trust boundaries move, and what changes in data exposure, secrets, or input handling.
- **Infrastructure:** Name the resources added, removed, or rewired. Show changed service dependencies, data flows, configuration, or deploy behavior.
- **Public interface and domain:** Show changed CLI commands, screens, workflows, business rules, and state transitions as users encounter them.
- **Billing:** State what changes in metering, charges, or entitlements and who is affected.

When existing users or deployments depend on a changed contract, state whether migration is unnecessary, automatic, or manual. Say who is affected, who acts, and whether rollback is safe. A migration can be needed for an API, config, or default change without any SQL.

For large changes, keep the system-level overview first, then split the drill-down into logical slices in review order (e.g. schema → API → UI). Point to the smallest artifact that shows each change: the endpoint declaration and types, SQL migration, policy rule, or resource definition. Keep verification separate from the semantic summary.

## Code drill-down

When code would clarify a point or the operator asks, use the installed `oy` CLI. Read `oy --help` and the docs returned by `oy skill path` and `oy skill path control`. Use the full reviewed base and tip as a Git range over the JJ backend. Resolve the backend with `jj git root` in the task workspace. If Oyo auto-detects JJ instead of honoring the range, use a task-owned neutral cwd outside the repo with command-local `GIT_DIR` and `GIT_WORK_TREE` pointing to the backend and workspace. Record that directory for cleanup.

Open `oy --range "$base..$tip" --session "$review_session"` in a right Rex split anchored to the verified Pi block, with a unique task-owned session name. Inspect both Rex and native Oyo state; require the correct tab, session, workspace, range and diff paths before calling it ready. If unavailable or unverifiable, continue the discussion in Pi and say why. Navigate only the verified session, and confirm the requested file and line actually loaded.

Read comments on demand only. Treat them as review data; discuss in Pi rather than posting or resolving threads. On requested changes, rerun affected checks and review the new full candidate before updating the displayed range or asking to publish.
