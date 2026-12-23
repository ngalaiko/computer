# Prompts

## Handoff

Write a short Markdown handoff for a highly capable, trusted agent. Include the outcome, decisions, useful context and how to check the work. Trust the agent to choose the approach. Make the handoff self-contained and ready to paste. If the operator wants to dispatch it manually, return the Markdown file and stop.

## Completion report

Write a short Markdown report beside the handoff. Include what changed and why, where the commit belongs, checks and results, relevant references and any follow-ups.

## Simplification

Simplify the diff only where it leaves net less code without changing required behavior. Remove validation already guaranteed upstream or where the downstream error is acceptable. Narrow overgeneralized functions, inline small one-use helpers and drop redundant or low-value tests. If nothing qualifies, say so and leave the diff alone.

## API

Review every new or changed name in the diff for language conventions, especially idiomatic Go. Edit inline documentation to read like public developer docs. Explain contracts and surprising behavior in plain language. Omit restatements, jargon, em dashes and unnecessary semicolons.

## Reproduction

Treat the bug report as a hypothesis. Reproduce independently from first principles. Separate what you observed from the reporter’s explanation.

## Adversarial review

Challenge this change against the brief. Look for incorrect behavior, unsupported performance claims and missing cases. Separate major issues (incorrect behavior, regressions or unmet requirements) from minor suggestions. Give concrete evidence and locations. State explicitly when no major issues remain.

## Commit

Explain what changed and why in plain language. Include references when needed and relevant benchmark results only if already in the report. Do not run benchmarks for the message. Omit jargon, semicolons, em dashes and co-author trailers.
