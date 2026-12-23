# Test Report

Date: 2026-12-18
Branch: session-3-agents-mcp

---

## Test Counts

| Suite | Before | After | Delta |
|---|---|---|---|
| Backend (vitest) | 243 / 243 passed | 276 / 276 passed | +33 |
| Frontend (vitest) | 33 / 33 passed | 33 / 33 passed | 0 |

Zero regressions introduced.

---

## Business Rules from TASK.md — Coverage Status

### 3.1 Visit Lifecycle (State Machine)

| Rule | Status | Location |
|---|---|---|
| Valid forward edges (Appointment → WorkOrder → InProgress → Ready → Paid → Closed) | Covered before | WorkOrderStateMachine.test.ts TC-01–07, workOrderStatus.test.ts TC-WS-01/02 |
| OnHold side state (InProgress ↔ OnHold) | Covered before | WorkOrderStateMachine.test.ts TC-03/04, workOrderStatus.test.ts TC-WS-16 |
| Cancel edges (Appointment, WorkOrder only) | Covered before | WorkOrderStateMachine.test.ts TC-08–10, TC-14, TC-WS-04/05/15 |
| Cancel requires non-empty cancelReason | Covered before | WorkOrderStateMachine.test.ts cancel reason guard group |
| cancelReason persisted in DB on cancel | Added | workOrderStatus.test.ts TC-WS-17 |
| Skip guard (e.g. Appointment → InProgress blocked) | Covered before | WorkOrderStateMachine.test.ts TC-11, workOrderStatus.test.ts TC-WS-03 |
| Zero-balance guard for Paid transition | Covered before | WorkOrderStateMachine.test.ts TC-12, workOrderStatus.test.ts TC-WS-06 |
| Terminal state guards (Closed, Cancelled no outbound) | Covered before | WorkOrderStateMachine.test.ts TC-13/14, workOrderStatus.test.ts TC-WS-10 |
| Additional blocked transition edges (OnHold→Cancelled, OnHold→Ready, Ready→Cancelled, etc.) | Added | WorkOrderStateMachine.test.ts additional blocked transitions group |
| ADMIN-only rollback | Covered before | WorkOrderStateMachine.test.ts TC-15–17, workOrderStatus.test.ts TC-WS-07/08/09 |
| Rollback from Closed blocked at service layer (extra guard) | Added | WorkOrderStateMachine.test.ts rollback group, workOrderStatus.test.ts TC-WS-10 |
| `isRollbackTransition()` utility function | Added | WorkOrderStateMachine.test.ts isRollbackTransition group |
| Full lifecycle (Appointment → Closed) end-to-end | Added | workOrderStatus.test.ts TC-WS-22 |
| OnHold cycle with two AuditLog entries | Added | workOrderStatus.test.ts TC-WS-20 |
| OnHold → Cancelled blocked at API level | Added | workOrderStatus.test.ts TC-WS-21 |
| STATUS_CHANGE AuditLog on Cancelled transition | Added | workOrderStatus.test.ts TC-WS-18 |
| STATUS_CHANGE AuditLog on Closed transition | Added | workOrderStatus.test.ts TC-WS-19 |

### 3.2 Calculations, Auditing & Data Integrity

| Rule | Status | Location |
|---|---|---|
| totalAmount auto-calculated from LineItem subtotals | Covered before | lineItems.test.ts TC-LI-01–03, TC-LI-11/12/18/20 |
| AMOUNT_CHANGE AuditLog on line item add | Covered before | lineItems.test.ts TC-LI-04 |
| AMOUNT_CHANGE AuditLog on line item update | Covered before | lineItems.test.ts TC-LI-13 |
| AMOUNT_CHANGE AuditLog on line item delete | Covered before | lineItems.test.ts TC-LI-19 |
| AMOUNT_CHANGE AuditLog on payment record | Covered before | payments.test.ts TC-PAY-01 |
| AMOUNT_CHANGE AuditLog fromValue/toValue match paidAmount delta | Added | payments.test.ts TC-PAY-13 |
| STATUS_CHANGE / ROLLBACK AuditLog on status transition | Covered before | workOrderStatus.test.ts TC-WS-01/08 |
| Soft-delete Customer — sets deletedAt, row not removed | Covered before | customers.test.ts TC-CUST-18 |
| Soft-delete Vehicle — sets deletedAt, row not removed | Covered before | vehicles.test.ts TC-VEH-17 |
| Soft-deleted records excluded from list/search | Covered before | customers.test.ts TC-CUST-08/23, vehicles.test.ts TC-VEH-09/22 |
| Historical WorkOrders remain intact after Customer soft-delete | Added | customers.test.ts TC-CUST-26 |
| Historical WorkOrders remain intact after Vehicle soft-delete | Added | vehicles.test.ts TC-VEH-25/26 |
| Soft-deleted customer excluded from search | Added | customers.test.ts TC-CUST-27 |

### Payment Guards

| Rule | Status | Location |
|---|---|---|
| Payment blocked on Closed work order | Covered before | payments.test.ts TC-PAY-04 |
| Payment blocked on Cancelled work order | Added | payments.test.ts TC-PAY-11 |
| Overpayment allowed (no guard) | Added | payments.test.ts TC-PAY-12 |
| amount ≤ 0 blocked | Covered before | payments.test.ts TC-PAY-06/07 |
| Multiple payments accumulate paidAmount | Covered before | payments.test.ts TC-PAY-10 |

### RBAC

| Rule | Status | Location |
|---|---|---|
| MECHANIC cannot create/update/delete customers | Covered before | customers.test.ts TC-CUST-06/16/20 |
| MECHANIC cannot create/update/delete vehicles | Covered before | vehicles.test.ts TC-VEH-08/15/19 |
| MECHANIC cannot create work orders | Covered before | workOrders.test.ts TC-WO-03 |
| MECHANIC cannot record payments | Covered before | payments.test.ts TC-PAY-05 |
| MECHANIC restricted to assigned work orders only | Covered before | workOrderStatus.test.ts TC-WS-11a/11b, lineItems.test.ts TC-LI-05/06 |
| ADMIN-only rollback | Covered before | workOrderStatus.test.ts TC-WS-07/08 |
| ADMIN-only employee management | Covered before | catalog.test.ts TC-CAT-33–46 |

---

## New Test Files / Cases Added

All new tests were added to existing test files.

### `/backend/src/__tests__/WorkOrderStateMachine.test.ts` (+20 tests)

| Test case | Description |
|---|---|
| `ADMIN rollback from Closed to Paid succeeds in the pure state machine` | Documents that the pure SM allows rollback from Closed; the service layer adds the extra 409 guard |
| `OnHold → Cancelled is blocked` | Cancel is only allowed before InProgress |
| `OnHold → Ready is blocked` | OnHold can only resume to InProgress |
| `OnHold → Closed is blocked` | OnHold cannot skip to terminal state |
| `Ready → Cancelled is blocked` | Cancel blocked after InProgress |
| `Paid → Cancelled is blocked` | Cancel blocked after InProgress |
| `Closed → OnHold is blocked` | Closed is terminal |
| `Appointment → Closed is blocked (skip multiple steps)` | Multi-step skip guard |
| `Appointment → Paid is blocked (skip multiple steps)` | Multi-step skip guard |
| `Ready → Paid blocked when paidAmount is 0 and totalAmount > 0` | Zero-balance guard with explicit 0 paidAmount |
| `Ready → Paid allowed when totalAmount is 0 and paidAmount defaults to 0` | Defaults cover the zero-total case |
| `isRollbackTransition: InProgress → WorkOrder is a rollback` | Tests utility function |
| `isRollbackTransition: Ready → Appointment is a rollback (multi-step)` | Tests utility function |
| `isRollbackTransition: WorkOrder → InProgress is NOT a rollback` | Forward transition returns false |
| `isRollbackTransition: Appointment → WorkOrder is NOT a rollback` | Forward transition returns false |
| `isRollbackTransition: Cancelled → WorkOrder returns false` | Cancelled has fromChainIndex -1 |
| `isRollbackTransition: InProgress → OnHold returns false` | OnHold not a main-chain target |
| `isRollbackTransition: Ready → Cancelled returns false` | Cancelled not a main-chain target |
| `isRollbackTransition: OnHold → WorkOrder is a rollback` | OnHold treated as InProgress index |
| `isRollbackTransition: Closed → Paid is a rollback` | Closed is in MAIN_CHAIN at index 5 |

### `/backend/src/__tests__/workOrderStatus.test.ts` (+7 tests)

| Test case | Description |
|---|---|
| `TC-WS-17: cancelReason is persisted in work order record when cancelled` | Verifies DB field written, not just status |
| `TC-WS-18: STATUS_CHANGE AuditLog written when transitioning to Cancelled` | fromValue/toValue verified |
| `TC-WS-19: STATUS_CHANGE AuditLog written when transitioning to Closed` | fromValue/toValue and actorId verified |
| `TC-WS-20: InProgress → OnHold → InProgress cycle writes two AuditLog entries` | Full cycle with audit verification |
| `TC-WS-21: OnHold → Cancelled blocked at API level (409)` | Integration-level guard for pre-InProgress cancel rule |
| `TC-WS-22: full lifecycle Appointment → Closed succeeds` | End-to-end happy path |

### `/backend/src/__tests__/payments.test.ts` (+3 tests)

| Test case | Description |
|---|---|
| `TC-PAY-11: returns 409 when recording payment on a Cancelled work order` | Guards both Closed and Cancelled |
| `TC-PAY-12: paying more than totalAmount is accepted (no overpayment guard)` | Documents overpayment behavior |
| `TC-PAY-13: AuditLog fromValue/toValue reflect paidAmount before and after payment` | Verifies delta encoding |

### `/backend/src/__tests__/customers.test.ts` (+2 tests)

| Test case | Description |
|---|---|
| `TC-CUST-26: soft-deleting a customer does NOT remove their WorkOrder records` | Historical records preserved per TASK.md |
| `TC-CUST-27: phone number of a soft-deleted customer excluded from search` | Confirms search exclusion |

### `/backend/src/__tests__/vehicles.test.ts` (+2 tests)

| Test case | Description |
|---|---|
| `TC-VEH-25: soft-deleting a vehicle does NOT remove its WorkOrder records` | Historical records preserved per TASK.md |
| `TC-VEH-26: soft-deleted vehicle's work order still accessible` | Work order retrievable via GET /api/work-orders/:id |

---

## Remaining Gaps (not addressed — out of scope)

- **CUSTOMER role**: TASK.md mentions a CUSTOMER role with read-only access to their own vehicles and visit history. The implemented application does not expose CUSTOMER role routes; no tests exist. This is an unimplemented feature, not a test gap.
- **Closed state rollback in state machine**: `rollback(Closed, Paid, ADMIN, 'reason')` succeeds in the pure `WorkOrderStateMachine` because `fromChainIndex('Closed')` returns 5. The service-layer extra guard (`if (workOrder.status === 'Closed')`) correctly blocks this. The REFACTOR_NOTES flag this as a future targeted fix to centralize the guard inside the state machine.
