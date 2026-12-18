# Car Repair Station — Project Conventions

## Architecture & Source of Truth
- `TASK.md`: Functional requirements, entities, and business rules.
- `context/PLAN.md`: Ordered implementation increments (`INC-01`, `INC-02`, ...).
- `context/PROGRESS.md`: Log of completed increments, test outcomes, and blockers.
- Stack: Monorepo with `backend/` (Node.js, Express, TypeScript, Prisma + SQLite) and `frontend/` (React, Vite, TypeScript).

## Build & Test Commands
- Build all: `npm run build`
- Backend build: `npm --prefix backend run build`
- Backend tests: `npm --prefix backend test`
- Frontend build: `npm --prefix frontend run build`
- Frontend tests: `npm --prefix frontend test`

## Global Non-Negotiable Constraints
- Never hard-delete `Customer` or `Vehicle` records; always set `deletedAt` and exclude soft-deleted rows by default.
- Keep `WorkOrder` state transition logic strictly centralized inside `WorkOrderStateMachine`—never scatter status transition `if` blocks across routes or controllers.
- Record an `AuditLog` entry on every status transition and every change to `totalAmount` or `paidAmount`.

## MCP Setup (Playwright Browser Automation)
- **Configuration:** Defined in `.mcp.json` at the repository root using `@playwright/mcp@latest` (`npx -y @playwright/mcp@latest`).
- **Verification:** Launch `codemie-claude` in the root folder and run `/mcp` to confirm the `playwright` server status is `connected`.
- **Running Browser QA:** Start both local servers first (`npm run dev:backend` on port `3001` and `npm run dev:frontend` on port `5173`), then invoke the `qa` subagent to run browser tests and record findings in `context/QA_REPORT.md`.
