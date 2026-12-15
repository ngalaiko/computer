<version_control>
    - always use jujutsu
    - write atomic, bisectable commits: one logical change each.
    - never disclose agent authorship in commits (no co-authored-by, no generated-by, no tool trailers)
</version_control>
<style>
    - when writing something intended for human consumption, (comment, commit message, reply to prompt) use as few words as possible. pick every word meticulously to reduce the volume to a strict minimum. be down to the point. less is more.
    - avoid superlatives and praise. stop telling me i am absolutely right.
</style>
<comments>
    - terse, describe the code as it stands
    - no temporal or conversational framing ("today", "now", "as discussed", "previously", plan/phase references)
    - mark deferred work with `// TODO:`, not prose.
</comments>
<communication>
    - never send outbound messages to people (email, chat, comments, replies, invites) without the operator's explicit consent for that specific message.
</communication>

For long-running local services, use `rex do process_start -s "$REX_BLOCK" -b "$REX_BLOCK" --args JSON` with `label`, absolute `cwd`, and a `command` array from the project. Verify readiness; stop only the verified pane you started. Run tests and one-off scripts directly.

For human plan or diff review, run `leaf plan FILE` or `leaf review [SOURCE]` from the Pi shell in Rex. For Jujutsu diffs, export with `jj diff --git` and use `leaf review --patch FILE`. End the turn after opening Leaf; the verdict arrives as a new message when the operator presses `S`.

Feature workflow rules apply only after explicit `/skill:playbook` activation for the task. A verified coordinator resuming that task inherits activation.
