---
name: maintaining-memory
description: Reads, searches, creates, and edits external Markdown memory notes. Use for recalling decisions, remembering preferences, or recording verified lessons.
license: MIT
compatibility: Requires filesystem access to ~/memory.
---

# Memory

Use `~/memory` for durable Markdown notes, separate from the shared Obsidian
vault `~/Vault`. Expand `~` to an absolute path for file tools. If memory is
unavailable, return a draft rather than writing elsewhere.

## Read, list, and search

Use available file-reading tools with pagination for the resolved note path.
Search filenames under the vault to list Markdown notes or a specific subfolder.
Search note contents, restricted to `*.md` when appropriate, for relevant facts,
preferences, decisions, and existing lessons before creating new entries.

Inspect dates and sources. Distinguish durable preferences from temporary state;
do not turn a tentative inference into an established user fact.

## Create a note

Use file-writing tools with the resolved absolute path and full Markdown content,
following the vault's existing layout. Keep notes concise and preserve provenance,
scope, and uncertainty where consequential. Never persist credentials.

## Append and targeted edits

- Read the target note first.
- Use an anchored edit when stable context identifies the intended section.
- Rewrite a whole note only when clearer and safe; preserve unrelated content.
- For a simple append with no stable context, a quoted shell operation is acceptable
  if it is the clearest safe option.
- Reconcile corrections instead of creating contradictory duplicates. Confirm
  scope before broad deletion.

Read back changes and report what was remembered, corrected, or removed. Do not
claim storage when only conversation context retains the information.

## Links and boundaries

If the vault uses wikilinks, link related content with `[[Note Name]]`; otherwise
follow its established link convention. Synchronization, backups, and ingestion
are infrastructure, not memory operations.

Persisted conversations are useful evidence but not automatically curated memory.
Saving memory does not authorize editing shared agent instructions or skills.
