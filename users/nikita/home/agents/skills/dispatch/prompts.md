# Prompts

Use when relevant, not as a checklist.

## Handoff

Write a short Markdown handoff for a highly capable, trusted agent. Include the outcome, decisions, useful context and how to check the work. Trust the agent to choose the approach.

## Simplification

Look for ways to leave less code. Check redundant validation, speculative abstractions, one-use helpers and low-value tests. There may be none. If so, say so.

## API

Read this diff as public developer documentation. Are names idiomatic? Explain the contract and surprising behavior plainly. Remove commentary that restates the code.

## Reproduction

Treat the bug report as a hypothesis. Reproduce independently from first principles. Separate what you observed from the reporter’s explanation.

## Adversarial review

Challenge this change against the brief. Look for incorrect behavior, unsupported performance claims and missing cases. Give concrete evidence and locations. If nothing is wrong, say so.

## Commit

Explain what changed and why. Use plain language. Include relevant measurements already collected. Leave out jargon and authorship trailers.
