"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const WorkOrderStateMachine_1 = require("../services/WorkOrderStateMachine");
const workOrder_1 = require("../types/workOrder");
const { Appointment, WorkOrder, InProgress, OnHold, Ready, Paid, Closed, Cancelled } = workOrder_1.WorkOrderStatus;
const { ADMIN, ADVISOR, MECHANIC } = workOrder_1.EmployeeRole;
// ---------------------------------------------------------------------------
// Forward transitions — happy paths
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('forward transitions — valid edges', () => {
    (0, vitest_1.it)('TC-01: Appointment → WorkOrder (ADVISOR)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(Appointment, WorkOrder, ADVISOR)).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-02: WorkOrder → InProgress (ADVISOR)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(WorkOrder, InProgress, ADVISOR)).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-03: InProgress → OnHold (MECHANIC)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(InProgress, OnHold, MECHANIC)).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-04: OnHold → InProgress (MECHANIC) — resume', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(OnHold, InProgress, MECHANIC)).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-05: InProgress → Ready (ADVISOR)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(InProgress, Ready, ADVISOR)).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-06: Ready → Paid with balanced amounts (ADVISOR)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(Ready, Paid, ADVISOR, { totalAmount: 500, paidAmount: 500 })).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-07: Paid → Closed (ADVISOR)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(Paid, Closed, ADVISOR)).toEqual({ ok: true });
    });
});
// ---------------------------------------------------------------------------
// Cancel edges
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('cancel edges', () => {
    (0, vitest_1.it)('TC-08: Appointment → Cancelled with cancelReason', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(Appointment, Cancelled, ADVISOR, { cancelReason: 'No show' })).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-09: WorkOrder → Cancelled with cancelReason', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(WorkOrder, Cancelled, ADVISOR, { cancelReason: 'Customer request' })).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-10: InProgress → Cancelled is blocked (even with cancelReason)', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(InProgress, Cancelled, ADVISOR, { cancelReason: 'x' });
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
});
// ---------------------------------------------------------------------------
// Skip guard
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('skip guard', () => {
    (0, vitest_1.it)('TC-11: Appointment → InProgress is blocked (skip not allowed)', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Appointment, InProgress, ADVISOR);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
});
// ---------------------------------------------------------------------------
// Zero-balance guard
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('zero-balance guard', () => {
    (0, vitest_1.it)('TC-12: Ready → Paid blocked when totalAmount ≠ paidAmount', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Ready, Paid, ADVISOR, {
            totalAmount: 500,
            paidAmount: 400,
        });
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('Ready → Paid allowed when both amounts are zero', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(Ready, Paid, ADVISOR, { totalAmount: 0, paidAmount: 0 })).toEqual({ ok: true });
    });
});
// ---------------------------------------------------------------------------
// Terminal states
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('terminal states — no outbound transitions', () => {
    (0, vitest_1.it)('TC-13: Closed → WorkOrder is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Closed, WorkOrder, ADVISOR);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('TC-14: Cancelled → WorkOrder is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Cancelled, WorkOrder, ADVISOR);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
});
// ---------------------------------------------------------------------------
// Cancel reason guard
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('cancel reason guard', () => {
    (0, vitest_1.it)('Appointment → Cancelled without cancelReason is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Appointment, Cancelled, ADVISOR);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('WorkOrder → Cancelled with empty cancelReason is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(WorkOrder, Cancelled, ADVISOR, { cancelReason: '' });
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('WorkOrder → Cancelled with whitespace-only cancelReason is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(WorkOrder, Cancelled, ADVISOR, { cancelReason: '   ' });
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
});
// ---------------------------------------------------------------------------
// Rollback
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('rollback', () => {
    (0, vitest_1.it)('TC-15: MECHANIC cannot rollback', () => {
        const result = (0, WorkOrderStateMachine_1.rollback)(InProgress, WorkOrder, MECHANIC, 'reason');
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('TC-16: ADMIN rollback with valid reason succeeds', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.rollback)(InProgress, WorkOrder, ADMIN, 'reason')).toEqual({ ok: true });
    });
    (0, vitest_1.it)('TC-17: ADMIN rollback with empty reason is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.rollback)(InProgress, WorkOrder, ADMIN, '');
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('ADVISOR cannot rollback', () => {
        const result = (0, WorkOrderStateMachine_1.rollback)(InProgress, WorkOrder, ADVISOR, 'reason');
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('ADMIN rollback to a later state is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.rollback)(WorkOrder, InProgress, ADMIN, 'reason');
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('ADMIN rollback across multiple steps succeeds', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.rollback)(Ready, Appointment, ADMIN, 'major issue found')).toEqual({
            ok: true,
        });
    });
    (0, vitest_1.it)('ADMIN rollback from Cancelled is blocked (terminal state)', () => {
        const result = (0, WorkOrderStateMachine_1.rollback)(Cancelled, WorkOrder, ADMIN, 'reason');
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('ADMIN rollback to OnHold is blocked (not a main-chain state)', () => {
        const result = (0, WorkOrderStateMachine_1.rollback)(Ready, OnHold, ADMIN, 'reason');
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('ADMIN rollback from OnHold to WorkOrder succeeds', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.rollback)(OnHold, WorkOrder, ADMIN, 'reason')).toEqual({ ok: true });
    });
    (0, vitest_1.it)('ADMIN rollback from Closed to Paid succeeds in the pure state machine (service layer adds extra guard)', () => {
        // fromChainIndex('Closed') = 5, toChainIndex('Paid') = 4 → toIdx < fromIdx → allowed by pure SM.
        // WorkOrderService adds an extra 409 guard for Closed being terminal.
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.rollback)(Closed, Paid, ADMIN, 'reopening order')).toEqual({ ok: true });
    });
});
// ---------------------------------------------------------------------------
// Additional blocked transition edges
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('additional blocked transitions', () => {
    (0, vitest_1.it)('OnHold → Cancelled is blocked (cancel only allowed before InProgress)', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(OnHold, Cancelled, ADVISOR, { cancelReason: 'some reason' });
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('OnHold → Ready is blocked (OnHold can only resume to InProgress)', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(OnHold, Ready, ADVISOR);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('OnHold → Closed is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(OnHold, Closed, ADVISOR);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('Ready → Cancelled is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Ready, Cancelled, ADVISOR, { cancelReason: 'too late' });
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('Paid → Cancelled is blocked', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Paid, Cancelled, ADVISOR, { cancelReason: 'refund' });
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('Closed → OnHold is blocked (terminal state)', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Closed, OnHold, ADVISOR);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('Appointment → Closed is blocked (skip multiple steps)', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Appointment, Closed, ADMIN);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('Appointment → Paid is blocked (skip multiple steps)', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Appointment, Paid, ADMIN);
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('Ready → Paid blocked when paidAmount is 0 and totalAmount > 0', () => {
        const result = (0, WorkOrderStateMachine_1.transition)(Ready, Paid, ADVISOR, { totalAmount: 100, paidAmount: 0 });
        (0, vitest_1.expect)(result.ok).toBe(false);
    });
    (0, vitest_1.it)('Ready → Paid allowed when totalAmount is 0 and paidAmount defaults to 0', () => {
        // Both opts missing → defaults to 0 == 0
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.transition)(Ready, Paid, ADVISOR)).toEqual({ ok: true });
    });
});
// ---------------------------------------------------------------------------
// isRollbackTransition — utility function
// ---------------------------------------------------------------------------
(0, vitest_1.describe)('isRollbackTransition', () => {
    (0, vitest_1.it)('InProgress → WorkOrder is a rollback', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(InProgress, WorkOrder)).toBe(true);
    });
    (0, vitest_1.it)('Ready → Appointment is a rollback (multi-step)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(Ready, Appointment)).toBe(true);
    });
    (0, vitest_1.it)('WorkOrder → InProgress is NOT a rollback (forward)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(WorkOrder, InProgress)).toBe(false);
    });
    (0, vitest_1.it)('Appointment → WorkOrder is NOT a rollback (forward)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(Appointment, WorkOrder)).toBe(false);
    });
    (0, vitest_1.it)('Cancelled → WorkOrder returns false (Cancelled has fromChainIndex -1)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(Cancelled, WorkOrder)).toBe(false);
    });
    (0, vitest_1.it)('InProgress → OnHold returns false (OnHold is not a main-chain rollback target)', () => {
        // toChainIndex('OnHold') = -1 since OnHold is not in MAIN_CHAIN
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(InProgress, OnHold)).toBe(false);
    });
    (0, vitest_1.it)('Ready → Cancelled returns false (Cancelled is not a main-chain rollback target)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(Ready, Cancelled)).toBe(false);
    });
    (0, vitest_1.it)('OnHold → WorkOrder is a rollback (OnHold treated as InProgress index 2)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(OnHold, WorkOrder)).toBe(true);
    });
    (0, vitest_1.it)('Closed → Paid is a rollback (Closed is in MAIN_CHAIN at index 5)', () => {
        (0, vitest_1.expect)((0, WorkOrderStateMachine_1.isRollbackTransition)(Closed, Paid)).toBe(true);
    });
});
