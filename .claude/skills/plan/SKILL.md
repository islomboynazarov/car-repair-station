---
name: plan
description: Validates that TASK.md exists and invokes the planner subagent to generate or revise context/PLAN.md.
---

1. Check if `TASK.md` exists in the repository root. If it is missing, stop immediately and instruct the user to create `TASK.md` first.
2. Check if `context/PLAN_REVIEW.md` exists.
3. Delegate to the `planner` subagent:
   - If `context/PLAN_REVIEW.md` exists, instruct `planner` to run in **Revision Mode** using `context/PLAN_REVIEW.md`.
   - Otherwise, instruct `planner` to run in **Initial Planning Mode** from `TASK.md`.
4. Confirm that `context/PLAN.md` was written and summarize the total number of increments created.
