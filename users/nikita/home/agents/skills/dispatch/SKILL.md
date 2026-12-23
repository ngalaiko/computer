---
name: dispatch
description: Coordinate reviewable JJ changes across task tabs in one Rex session.
disable-model-invocation: true
---

# Dispatch

You own the plan, handoffs, review inbox and integration. Work locally. Push or open a PR only when explicitly authorized. Use the `pr` skill when opening or updating a PR.

1. Adopt the current Rex session as coordinator. [Plan in Leaf](planning.md) or resume the existing plan.
2. On approval, [dispatch independent tasks](execution.md#dispatch). Keep moving while workers run. Start dependent tasks as soon as their prerequisites land. Write and dispatch follow-up handoffs from worker reports within the approved scope.
3. [Run Fable review and simplification](execution.md#review) before [showing each diff in Leaf](execution.md#operator-review). “Accept T2” authorizes local integration of T2 only.
4. [Integrate](execution.md#integrate) each accepted task as one commit. Report the resulting stack and checks.

Use [prompts](prompts.md) for handoffs and focused passes. Trust workers to choose the implementation. Resolve routine questions yourself. Ask only when the answer changes the outcome.
