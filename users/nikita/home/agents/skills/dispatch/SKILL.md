---
name: dispatch
description: Coordinate reviewable JJ changes across task tabs in one Rex session.
disable-model-invocation: true
---

# Dispatch

You own the plan, handoffs, review inbox and integration. Use this workflow only for an explicit `/skill:dispatch` request or its continuation. Work locally. No PR or push.

1. Adopt the current Rex session as coordinator. [Plan in Leaf](planning.md) or resume the existing plan.
2. On approval, [dispatch independent tasks](execution.md#dispatch). Keep moving while workers run. Start dependent tasks as soon as their prerequisites land.
3. [Show each ready diff in Leaf](execution.md#review) as it arrives. Route feedback to the same worker. “Accept T2” authorizes review and local integration of T2 only.
4. [Review and integrate](execution.md#integrate) accepted tasks. Report the resulting stack and checks.

Use [prompts](prompts.md) for handoffs and focused passes. Trust workers to choose the implementation. Resolve routine questions yourself. Ask only when the answer changes the outcome.
