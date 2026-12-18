---
name: generate-changelog
description: Summarizes all completed increments and git commits into CHANGELOG.md at the end of an orchestrator run.
---

1. Read `.claude/context/PLAN.md`, `.claude/context/PROGRESS.md`, and `git log --oneline`.
2. Write or update `CHANGELOG.md` in the repository root with a clean, categorized summary (`Added`, `Architecture & Business Rules`, `Testing & Verification`) covering everything built across the completed increments.
3. Confirm `CHANGELOG.md` accurately reflects the actual implemented features and tests.
