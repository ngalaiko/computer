---
name: pr
description: Draft or update a pull request body, or summarize a change for the playbook's human review. Explain what changed at the system level, including API contracts, database changes, and migration.
---

# PR and review summaries

Review the full base-to-tip diff for the candidate, plus the issue or spec when available. Lead with what changed for users, consumers, or operators and why. Describe effects, not files. For a PR, write for someone who hasn't seen the conversation: link the issue or spec when available and flag reviewer focus or merge prerequisites.

## Semantic change summary

Include only affected areas. Name each contract, schema, rule, or component and say what was added, removed, or changed.

- **APIs and events:** Name the endpoint or event. Separate schema changes from behavior changes (errors, status codes, side effects, access). Identify affected consumers and breaking changes.
- **Database:** Name the tables, fields, and constraints that changed. Explain what happens to existing rows.
- **Security:** State who can do what before and after. Identify changes to trust boundaries, data exposure, secrets, or input handling.
- **Infrastructure:** Name the resources added, removed, or rewired. Explain changes to service dependencies, data flows, configuration, or deployment.
- **Public interface and domain:** Describe changed CLI commands, screens, workflows, business rules, or state transitions as users encounter them.
- **Billing:** Describe changes to metering, charges, or entitlements and who is affected.

When an existing contract changes, say whether migration is unnecessary, automatic, or manual. Identify who is affected, who acts, and whether rollback is safe. APIs, configuration, and defaults can require migration without any SQL.

For large changes, keep the overview first, then explain logical slices in review order (e.g. schema → API → UI). Link the smallest artifact that demonstrates each change: endpoint declaration and types, SQL migration, policy rule, or resource definition.

Keep verification separate. Report checks actually run and any gaps. Drafting a PR body does not authorize publishing it.
