# Source and adaptations

Adapted excerpts from the existing [agent-browser core skill](https://github.com/vercel-labs/agent-browser/blob/aff6125c023b810ea3f2e5deec5379e9a4270bdc/skill-data/core/SKILL.md)
at revision `aff6125c023b810ea3f2e5deec5379e9a4270bdc` (v0.38.1), matching the
CLI selected by the repository's pinned nixpkgs. Copyright 2025 Vercel Inc.
The accompanying `LICENSE` preserves the upstream Apache-2.0 license.

Modified: renamed to `browsing`, retained the snapshot/ref, reading, waiting,
session, and optional MCP workflows; removed runtime-specific permissions,
installers, destructive repairs, dashboard/cloud integrations, and templates.
Added Nix provisioning, external private paths, task-owned session cleanup,
SOPS credential guidance, and authorization boundaries. No unmodified references
or templates are required by this adapted skill.
