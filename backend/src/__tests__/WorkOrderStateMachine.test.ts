import { describe, expect, it } from 'vitest';
import { transition, rollback } from '../services/WorkOrderStateMachine';
import { WorkOrderStatus, EmployeeRole } from '../types/workOrder';

const { Appointment, WorkOrder, InProgress, OnHold, Ready, Paid, Closed, Cancelled } =
  WorkOrderStatus;
const { ADMIN, ADVISOR, MECHANIC } = EmployeeRole;

// ---------------------------------------------------------------------------
// Forward transitions — happy paths
// ---------------------------------------------------------------------------

describe('forward transitions — valid edges', () => {
  it('TC-01: Appointment → WorkOrder (ADVISOR)', () => {
    expect(transition(Appointment, WorkOrder, ADVISOR)).toEqual({ ok: true });
  });

  it('TC-02: WorkOrder → InProgress (ADVISOR)', () => {
    expect(transition(WorkOrder, InProgress, ADVISOR)).toEqual({ ok: true });
  });

  it('TC-03: InProgress → OnHold (MECHANIC)', () => {
    expect(transition(InProgress, OnHold, MECHANIC)).toEqual({ ok: true });
  });

  it('TC-04: OnHold → InProgress (MECHANIC) — resume', () => {
    expect(transition(OnHold, InProgress, MECHANIC)).toEqual({ ok: true });
  });

  it('TC-05: InProgress → Ready (ADVISOR)', () => {
    expect(transition(InProgress, Ready, ADVISOR)).toEqual({ ok: true });
  });

  it('TC-06: Ready → Paid with balanced amounts (ADVISOR)', () => {
    expect(
      transition(Ready, Paid, ADVISOR, { totalAmount: 500, paidAmount: 500 }),
    ).toEqual({ ok: true });
  });

  it('TC-07: Paid → Closed (ADVISOR)', () => {
    expect(transition(Paid, Closed, ADVISOR)).toEqual({ ok: true });
  });
});

// ---------------------------------------------------------------------------
// Cancel edges
// ---------------------------------------------------------------------------

describe('cancel edges', () => {
  it('TC-08: Appointment → Cancelled with cancelReason', () => {
    expect(
      transition(Appointment, Cancelled, ADVISOR, { cancelReason: 'No show' }),
    ).toEqual({ ok: true });
  });

  it('TC-09: WorkOrder → Cancelled with cancelReason', () => {
    expect(
      transition(WorkOrder, Cancelled, ADVISOR, { cancelReason: 'Customer request' }),
    ).toEqual({ ok: true });
  });

  it('TC-10: InProgress → Cancelled is blocked (even with cancelReason)', () => {
    const result = transition(InProgress, Cancelled, ADVISOR, { cancelReason: 'x' });
    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Skip guard
// ---------------------------------------------------------------------------

describe('skip guard', () => {
  it('TC-11: Appointment → InProgress is blocked (skip not allowed)', () => {
    const result = transition(Appointment, InProgress, ADVISOR);
    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Zero-balance guard
// ---------------------------------------------------------------------------

describe('zero-balance guard', () => {
  it('TC-12: Ready → Paid blocked when totalAmount ≠ paidAmount', () => {
    const result = transition(Ready, Paid, ADVISOR, {
      totalAmount: 500,
      paidAmount: 400,
    });
    expect(result.ok).toBe(false);
  });

  it('Ready → Paid allowed when both amounts are zero', () => {
    expect(
      transition(Ready, Paid, ADVISOR, { totalAmount: 0, paidAmount: 0 }),
    ).toEqual({ ok: true });
  });
});

// ---------------------------------------------------------------------------
// Terminal states
// ---------------------------------------------------------------------------

describe('terminal states — no outbound transitions', () => {
  it('TC-13: Closed → WorkOrder is blocked', () => {
    const result = transition(Closed, WorkOrder, ADVISOR);
    expect(result.ok).toBe(false);
  });

  it('TC-14: Cancelled → WorkOrder is blocked', () => {
    const result = transition(Cancelled, WorkOrder, ADVISOR);
    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Cancel reason guard
// ---------------------------------------------------------------------------

describe('cancel reason guard', () => {
  it('Appointment → Cancelled without cancelReason is blocked', () => {
    const result = transition(Appointment, Cancelled, ADVISOR);
    expect(result.ok).toBe(false);
  });

  it('WorkOrder → Cancelled with empty cancelReason is blocked', () => {
    const result = transition(WorkOrder, Cancelled, ADVISOR, { cancelReason: '' });
    expect(result.ok).toBe(false);
  });

  it('WorkOrder → Cancelled with whitespace-only cancelReason is blocked', () => {
    const result = transition(WorkOrder, Cancelled, ADVISOR, { cancelReason: '   ' });
    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Rollback
// ---------------------------------------------------------------------------

describe('rollback', () => {
  it('TC-15: MECHANIC cannot rollback', () => {
    const result = rollback(InProgress, WorkOrder, MECHANIC, 'reason');
    expect(result.ok).toBe(false);
  });

  it('TC-16: ADMIN rollback with valid reason succeeds', () => {
    expect(rollback(InProgress, WorkOrder, ADMIN, 'reason')).toEqual({ ok: true });
  });

  it('TC-17: ADMIN rollback with empty reason is blocked', () => {
    const result = rollback(InProgress, WorkOrder, ADMIN, '');
    expect(result.ok).toBe(false);
  });

  it('ADVISOR cannot rollback', () => {
    const result = rollback(InProgress, WorkOrder, ADVISOR, 'reason');
    expect(result.ok).toBe(false);
  });

  it('ADMIN rollback to a later state is blocked', () => {
    const result = rollback(WorkOrder, InProgress, ADMIN, 'reason');
    expect(result.ok).toBe(false);
  });

  it('ADMIN rollback across multiple steps succeeds', () => {
    expect(rollback(Ready, Appointment, ADMIN, 'major issue found')).toEqual({
      ok: true,
    });
  });

  it('ADMIN rollback from Cancelled is blocked (terminal state)', () => {
    const result = rollback(Cancelled, WorkOrder, ADMIN, 'reason');
    expect(result.ok).toBe(false);
  });

  it('ADMIN rollback to OnHold is blocked (not a main-chain state)', () => {
    const result = rollback(Ready, OnHold, ADMIN, 'reason');
    expect(result.ok).toBe(false);
  });

  it('ADMIN rollback from OnHold to WorkOrder succeeds', () => {
    expect(rollback(OnHold, WorkOrder, ADMIN, 'reason')).toEqual({ ok: true });
  });
});
