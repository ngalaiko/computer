# Source and adaptations

Adapted from the existing [filesystem-first vault skill](https://github.com/NousResearch/hermes-agent/blob/808520532cf7c48c3eccb09476fb3cde379b02e9/skills/note-taking/obsidian/SKILL.md).
The accompanying `LICENSE` preserves the upstream MIT notice.

Renamed to `maintaining-memory`; removed integration metadata, named tool calls,
runtime paths, and the guessed default vault. Retained the read/list/search/create/
append/edit/link workflow. Require explicit external storage, existing note
conventions, provenance, deduplication, and read-back verification. No runtime or
sync service is installed by this skill.
