---
name: jujutsu
description: Use when inspecting or changing Jujutsu (jj) revisions, stacks, bookmarks, remotes, or workspaces.
license: MIT
---

# Jujutsu

Adapted from [danverbraganza/jujutsu-skill](https://github.com/danverbraganza/jujutsu-skill/tree/85a8376a3a0d5cf16ecb9b0f3f48a48ce62c2/jujutsu) under the [MIT license](LICENSE).

## Working copy

- `@` is the working-copy revision; `@-` is its parent. jj snapshots file edits automatically. There is no staging step.
- Start with `jj status` and `jj --no-pager diff --git`. Follow the lifecycle in `AGENTS.md`; distinguish a completed change from unfinished work before starting another change. Review the diff before describing a change so it contains only the intended files.
- Prefer change IDs for revisions you will rewrite. Commit IDs identify exact snapshots and change on rewrite.
- Use `--no-pager` for logs and diffs, explicit paths for noninteractive splits, and `-m` when providing a description.

## Revisions and history

| Task                                            | Command                                         |
| ----------------------------------------------- | ----------------------------------------------- |
| Inspect the current stack                       | `jj --no-pager log -r 'trunk()..@'`             |
| Inspect one revision                            | `jj --no-pager show <change-id>`                |
| Continue a mutable change in this workspace     | `jj edit <change-id>`                           |
| Move selected fixes into an existing change     | `jj squash --into <change-id> <paths>`          |
| Extract selected paths into a separate revision | `jj split -m "Describe extracted work" <paths>` |
| Transplant a revision and its descendants       | `jj rebase -s <source> -o <destination>`        |
| Inspect recent repository operations            | `jj --no-pager op log`                          |

Check the exact targets before rewriting history. After a rewrite, verify the affected revisions and run `jj status` to spot conflicts. If recovery is needed, identify the operation in the log before considering `jj undo`; don't undo unrelated work.

## Bookmarks and remotes

- Bookmarks do not automatically advance to child revisions. A bookmark on a revision follows rewrites of that revision.
- Before an authorized push, inspect the exact revision to publish. Move the named bookmark with `jj bookmark move <name> --to <revision>`, then verify it with `jj bookmark list`. Push only that bookmark with `jj git push --remote <remote> -b <name>`.
- Use `jj git fetch --remote <remote>` to fetch. Inspect the updated bookmarks before rebasing. Use jj even in colocated repositories.

## Workspaces

- Workspaces share history and bookmarks but have separate working copies. Use `jj workspace list` to check ownership. Never have two writers edit the same working-copy revision.
- If jj reports a stale working copy, inspect the operation and use `jj workspace update-stale` when appropriate. Check status and look for divergent changes afterward.
