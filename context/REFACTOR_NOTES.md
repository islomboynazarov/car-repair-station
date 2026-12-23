# Refactor Notes

Date: 2026-12-18  
Branch: session-3-agents-mcp

---

## Audit scope

| Area | Files checked |
|---|---|
| Backend services | WorkOrderService, WorkOrderStateMachine, PaymentService, CustomerService, VehicleService, CatalogService |
| Backend routes | All files under `backend/src/routes/` |
| Frontend | All components and pages under `frontend/src/` |

---

## Violations fixed

### 1 — Duplicated state-machine logic in WorkOrderService

**Rule violated:** WorkOrder state transition logic must be strictly centralized inside `WorkOrderStateMachine`.

`WorkOrderService.ts` contained its own private `STATUS_MAIN_CHAIN` array and `isRollback(current, target)` function that duplicated internal logic already in `WorkOrderStateMachine.ts`. Any change to the main-chain ordering in the state machine would silently fail to propagate to `WorkOrderService`, creating a drift risk.

**Fix:**
- Exported a new `isRollbackTransition(from, to)` function from `WorkOrderStateMachine.ts` that wraps the existing private `fromChainIndex` / `toChainIndex` helpers.
- Removed `STATUS_MAIN_CHAIN` and `isRollback` from `WorkOrderService.ts`; replaced the call site with `WorkOrderStateMachine.isRollbackTransition(...)`.

### 2 — Duplicated `httpError` utility across five service files

`WorkOrderService.ts` and `PaymentService.ts` each defined an identical private `httpError(message, statusCode)` function. `CustomerService.ts`, `VehicleService.ts`, and `CatalogService.ts` used equivalent inline patterns (`const err = new Error(...); (err as ...).statusCode = N; throw err`).

**Fix:**
- Created `backend/src/utils/httpError.ts` as a single canonical implementation.
- Removed all five local definitions; replaced with `import { httpError } from '../utils/httpError'`.

**Net diff:** 36 lines added, 87 lines removed across 5 modified files + 1 new file.

---

## Clean — no violations found

| Constraint | Status |
|---|---|
| Never hard-delete Customer or Vehicle | Clean — `softDelete` sets `deletedAt`; all reads filter `deletedAt: null` |
| State transitions centralized in WorkOrderStateMachine | Clean — no inline transition guards in routes or controllers |
| AuditLog on every status transition and amount change | Clean — every `transitionStatus` call and every line-item / payment mutation writes an audit entry inside the same Prisma transaction |
| Frontend API calls centralized in `api/client.ts` | Clean — no component calls `fetch` directly |

---

## Remaining finding (not changed — out of scope)

`WorkOrderService.transitionStatus` has a guard:

```typescript
if (workOrder.status === 'Closed') {
  throw httpError("Work order is in terminal state 'Closed' and cannot be transitioned", 409);
}
```

This guard is necessary because `WorkOrderStateMachine.rollback` does not treat `Closed` as a terminal source state (`fromChainIndex('Closed')` returns 5, not -1), so without it an ADMIN could roll back from `Closed`. The correct fix is to make `fromChainIndex` return -1 for `Closed`, which would fully centralize this rule inside the state machine. However, that changes state-machine behavior and is outside the scope of behavior-preserving refactoring. Flagged for a future targeted fix.

---

## Test results

| Suite | Before | After |
|---|---|---|
| Backend (vitest) | 243 / 243 passed | 243 / 243 passed |
| Frontend (vitest) | 33 / 33 passed | 33 / 33 passed |
| Backend TypeScript build | clean | clean |
| Frontend TypeScript + Vite build | clean | clean |

Zero regressions introduced.
