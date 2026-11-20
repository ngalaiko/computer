# Human review

## Human review

Review the full pinned base-to-tip diff on the task bookmark, not just `@` or the last commit. Keep that candidate stable during discussion. In Pi, describe the change using [Semantic change summary](#semantic-change-summary). Say where you want the operator to look and what, if anything, they need to decide. Keep detailed evidence in the task note and offer code drill-down for specifics. If acceptance checks fail or required evidence is missing, present the blockers as such, not as review-ready. Hold publication until the operator has reviewed the exact candidate and separately confirmed publication.

On requested changes, rerun affected checks and review the new full candidate before showing it or asking to publish.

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
