---
name: pr
description: Draft or update a pull request body, or summarize a change for human review. Explain behavior, compatibility, risk and verification.
---

# PR and review summaries

Read the full diff from the merge base to the candidate tip, the issue or spec, and any existing PR body. Check the code behind the claims. Use the actual PR target, defaulting to `trunk()` for local work.

Lead with who is affected, what changes for them and why. Link the issue or spec when available. Write for a reviewer who hasn't seen the conversation. A small change may need only a paragraph and a verification note.

## What deserves attention

When there is real risk, put the likeliest serious failure near the top. Explain who would notice and what the reviewer should check. Flag merge or rollout prerequisites.

Always consider existing installations. If compatibility is in question, say whether migration is unnecessary, automatic or manual, and why. Describe the steps, who performs them and how to roll back. Consider stored data, formats, defaults, configuration and deployment order, not just SQL.

Describe only affected areas, by effect rather than file name:

- **APIs and events:** Name the contract and its consumers. Separate request, response or payload changes from behavior such as errors, status codes, access and side effects. Call out breaking changes.
- **Data:** Name changed tables, fields and constraints. Explain what happens to existing rows.
- **Security:** Explain who can do what before and after. Identify relevant trust boundaries, exposed data, secret handling or new dependencies.
- **Services and infrastructure:** Trace changes to callers, resources, dependencies and data flow. Distinguish what gets created, updated, replaced or removed.
- **Product and billing:** Show the changed command, screen, workflow or business rule as users encounter it. Explain changes to metering, charges or entitlements.

## Guide the review

For a large change, give the overview first. Walk through logical slices in dependency order. Point to the contract, the decision that changes behavior and the edge worth checking. Skip the file inventory.

Link the relevant words to the smallest code range that supports the claim. For schema changes, link the declaration and types rather than a handler body or generated client. Use commit permalinks for published code and repo-relative paths with `#L12-L20` for local review.

Keep verification separate. State what was checked, the outcome and material gaps. Distinguish local results from CI. A test in the diff is not evidence that it passed.

## Updating a draft

Preserve accurate text and author context. Revise affected sections rather than appending a changelog. After a rebase or force-push, recheck the full diff, remove obsolete claims and refresh links and verification against the new tip.

Drafting does not authorize publishing.
