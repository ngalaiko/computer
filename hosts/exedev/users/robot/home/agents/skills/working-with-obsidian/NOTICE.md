# Source and adaptations

Adapted from [kepano/obsidian-skills](https://github.com/kepano/obsidian-skills/tree/3ccff5338ea700537839b21900aa5358a0402c98/skills/obsidian-markdown)
at the linked revision. The accompanying `LICENSE` preserves the upstream MIT
copyright and permission notice. The three Markdown reference files are unchanged.

Renamed to `working-with-obsidian` for local naming conventions. Added explicit
external-vault selection, filesystem tools, privacy and sync boundaries, and
backlink verification for filesystem renames. Preserve existing note conventions
instead of mandating frontmatter or wikilinks. Rendering checks are conditional
on a running Obsidian instance; the official CLI is not a headless dependency.
