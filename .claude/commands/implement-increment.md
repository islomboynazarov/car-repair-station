---
description: Validate dependencies and execute a single increment from context/PLAN.md using the implementation agent.
argument-hint: <increment-number-or-id>
disable-model-invocation: true
---

You are orchestrating the implementation of increment `$ARGUMENTS` from `context/PLAN.md`.

## Pre-Flight Validation (Must Pass Before Implementation)
1. Verify that `$ARGUMENTS` was provided. If empty, stop and ask the user to pass an increment number or ID (e.g., `/implement-increment 1` or `/implement-increment INC-01`).
2. Read `context/PLAN.md` and locate the increment matching `$ARGUMENTS` (e.g., `1` or `01` matches `INC-01`). If not found, stop and report the error.
3. **Check Status:** Verify that the increment's current status is `pending`. If it is already `completed`, stop and inform the user.
4. **Check Dependencies:** Look at the increment's `Dependencies` field. Verify that every listed prerequisite increment has status `completed` in `context/PLAN.md`. If any dependency is not `completed`, stop immediately and list the unfinished dependencies.

## Execution
If all pre-flight checks pass:
- Delegate to the `implementation` subagent, passing it the exact increment ID (`INC-XX`) and title from `context/PLAN.md`.
- After the subagent finishes, summarize the diff, test outcomes, and updated status in `context/PLAN.md` and `context/PROGRESS.md`.
