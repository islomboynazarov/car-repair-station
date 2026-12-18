---
description: Perform pre-flight repository/plan checks and launch the autonomous orchestrator agent end-to-end.
disable-model-invocation: true
---

You are launching the autonomous SDLC orchestrator. Perform these **Pre-Flight Checks** first:

1. **Plan Check:** Verify `.claude/context/PLAN.md` exists and contains at least one increment with status `pending`. If missing or no `pending` increments exist, stop immediately and instruct the user to run the `planner` agent first.
2. **Git Repository Check:** Run `git status` and `git config user.name` via Bash to verify this is an initialized Git repository with a configured commit author and a clean working tree (aside from `.claude/` untracked setup files). If not initialized, stop and report the error.
3. **Commit Setup Artifacts (if needed):** If `.claude/` configuration files or `PLAN.md` are uncommitted, stage and commit them (`git add .claude/ CLAUDE.md TASK.md .mcp.json .gitignore && git commit -m "chore: configure orchestrator, hooks, and plan"`).

## Launch Orchestrator
Once pre-flight checks pass:
- Delegate to the **`orchestrator`** subagent to execute all `pending` increments in `.claude/context/PLAN.md` end-to-end until it outputs **`Workflow Complete`**.
