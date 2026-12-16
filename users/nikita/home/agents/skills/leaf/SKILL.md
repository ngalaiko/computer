---
name: leaf
description: Open plans and diffs in Leaf for human review and collect the verdict in Pi.
---

Run from the requesting Pi pane in Rex. Use absolute file paths.

- Plan: `leaf plan --reply-to "$REX_BLOCK" "$plan"`
- Changes: `leaf review --reply-to "$REX_BLOCK" "$source"`
- JJ changes: export the intended diff to a patch, then review it:

```sh
jj diff --git --from "$base" --to "$tip" > "$patch"
leaf review --reply-to "$REX_BLOCK" --patch "$patch"
```

For the working-copy change alone, use `jj diff --git > "$patch"`.

End the turn after opening the review. The operator presses `S` to send the verdict and comments back to Pi.
