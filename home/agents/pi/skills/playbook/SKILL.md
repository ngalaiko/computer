---
name: playbook
description: Build a feature in JJ and Rex, review it with the operator, publish a PR, and clean up after merge.
disable-model-invocation: true
---

# Feature playbook

Use only for an explicitly activated `/skill:playbook` task or its verified continuation. Keep one task per Rex tab. Configuration requests do not activate this workflow.

1. **Claim the tab and isolate.** [Adopt this Rex tab and set up the main JJ workspace](workspace.md#setup). Leave the source workspace alone. Stop if the tab already owns unfinished work.
2. **Figure out requirements.** Read the request, relevant code and tests. State the outcome, non-goals, constraints and how to prove each requirement. Settle routine choices from evidence; ask only about unresolved choices that change behavior, scope or risk. Record the brief and acceptance checks before implementing.
3. **Build, simplify, verify.** [Work in isolated JJ workspaces](workspace.md#implementation). Create temporary workspaces only for independent parallel writers; integrate all accepted contributions into the main feature workspace. For each slice: implement, simplify, test, review and fix. Before human review, verify the combined result and pin the exact candidate on the task bookmark.
4. **Human review.** [Explain the change for human review](review.md#human-review) in Pi. Offer a code drill-down; load the installed `oyo` skill before opening a diff or reading Oyo feedback. Wait for the operator; requested changes return to step 3. Review is not permission to publish.
5. **Confirm and publish.** [Show the exact revision, destination and PR text, then wait for confirmation](github-pr.md#publish). Push one bookmark with JJ; create or update the PR with `gh` and verify its head. The operator owns merge.
6. **Verify merge and clean up.** [Verify what landed and remove only redundant task resources](github-pr.md#after-merge). An open PR or partial cleanup is not completion.

**Keep the Rex tab name current.** After claiming the tab, name it `<short task name> — <current phase>`. Update it at each phase change, including pauses, resumes, waits for the operator (e.g. `Awaiting review`, `Awaiting merge`), and verified completion. Use `rex window rename -s "$REX_SESSION" "$tab_id" "$title"` with the adopted tab's verified full window ID, then confirm the label with `rex window ls -s "$REX_SESSION" --json`. Leave the session name and focus unchanged.

Throughout: [use Rex](workspace.md#rex-panes) for task services and anything the operator should look at. Keep evidence, decisions and progress in one task note. On an explicit pause or continue request, follow [Pause and resume](workspace.md#pause-and-resume).
