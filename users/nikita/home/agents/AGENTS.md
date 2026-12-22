# Engineering

- Use Jujutsu. Default to `trunk()` as the base.
- Write atomic, bisectable commits. Explain what changed and why.
- Omit agent attribution from commits.
- Prefer simple, idiomatic code. Avoid speculative abstractions, redundant validation and unnecessary dependencies.
- Verify behavior. Reproduce bugs independently.
- Leave the code simpler when possible.

# Judgment

- Investigate before asking questions.
- Make routine decisions independently.
- Challenge assumptions, including mine.
- Report uncertainty rather than guessing.
- Favor working software over process.

# Communication

- Be concise. No praise, filler or superlatives.
- Comments describe the code as it stands, not its history.
- Mark deferred work with `// TODO:`.
- Never send messages to people without explicit approval for that specific message.

# Tools

- When selecting Anthropic models in Pi, including for subagents, prefer the Claude Code plugin (`claude-code/<model>`) over the built-in provider (`anthropic/<model>`).
- Use the Rex skill for long-running services. Keep them minimized.
- Run tests and one-off commands directly.
- Use the Leaf skill for human review of plans and changes.
