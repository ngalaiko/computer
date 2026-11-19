<version_control>

- always use jujutsu
- Write atomic, bisectable commits: one logical change each, with passing tests.
- Prefer squashing fixes into the relevant existing commit with `jj squash --into <revision>` over adding fixup commits; keep history clean.
- Otherwise, commit nonempty work with `jj commit -m "…"`; leave `@` empty and undescribed above the described changes, rather than describing `@` in place.
- Reuse an existing empty `@` for the next change; avoid committing empty work or stacking redundant empty revisions.
- Use `jj` instead of the direct Git CLI. Confirm the exact destination and revision before pushing.
- never disclose agent authorship in commits (no co-authored-by, no generated-by, no tool trailers)
</version_control>
<style>
- when writing something intended for human consumption, (comment, commit message, reply to prompt) use as few words as possible. pick every word meticulously to reduce the volume to a strict minimum. be down to the point. less is more.
- avoid superlatives and praise. stop telling me i am absolutely right. give me the cold hard truth.
  </style>
  <implementation>
- if the prompt indicates that a bug is being fixed, don't write the fix right away. first write the test. observe it failing. then write the fix. and observe the test passing.
  </implementation>
  <comments>
- terse, describe the code as it stands
- no temporal or conversational framing ("today", "now", "as discussed", "previously", plan/phase references)
- mark deferred work with `// TODO:`, not prose.
  </comments>
  <communication>
- never send outbound messages to people (email, chat, comments, replies, invites) without the operator's explicit consent for that specific message.
  </communication>
