/**
 * WorkOrderStateMachine — pure TypeScript module with no database I/O.
 *
 * All WorkOrder status transition logic is centralized here. No other module
 * may contain inline if (status === ...) transition guards.
 */

import {
  WorkOrderStatus,
  EmployeeRole,
  TransitionOptions,
} from '../types/workOrder';

export type { TransitionOptions } from '../types/workOrder';
export type { WorkOrderStatus, EmployeeRole } from '../types/workOrder';

export type TransitionResult = { ok: true } | { ok: false; reason: string };

/**
 * Valid forward transitions (including cancel edges where applicable).
 * InProgress → Cancelled is intentionally absent — cancellation is blocked
 * once work has started.
 */
const VALID_TRANSITIONS: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  [WorkOrderStatus.Appointment]: [WorkOrderStatus.WorkOrder, WorkOrderStatus.Cancelled],
  [WorkOrderStatus.WorkOrder]: [WorkOrderStatus.InProgress, WorkOrderStatus.Cancelled],
  [WorkOrderStatus.InProgress]: [WorkOrderStatus.OnHold, WorkOrderStatus.Ready],
  [WorkOrderStatus.OnHold]: [WorkOrderStatus.InProgress],
  [WorkOrderStatus.Ready]: [WorkOrderStatus.Paid],
  [WorkOrderStatus.Paid]: [WorkOrderStatus.Closed],
  [WorkOrderStatus.Closed]: [],
  [WorkOrderStatus.Cancelled]: [],
};

/**
 * Main chain order used for rollback validation.
 * OnHold is a side state and is NOT included; Cancelled is terminal.
 */
const MAIN_CHAIN: WorkOrderStatus[] = [
  WorkOrderStatus.Appointment,
  WorkOrderStatus.WorkOrder,
  WorkOrderStatus.InProgress,
  WorkOrderStatus.Ready,
  WorkOrderStatus.Paid,
  WorkOrderStatus.Closed,
];

/**
 * Returns the chain index of a status for rollback source comparison.
 * OnHold is treated as equivalent to InProgress (index 2) since it is a
 * temporary pause off the main chain.
 * Returns -1 for terminal states (Cancelled) that cannot be rolled back from.
 */
function fromChainIndex(status: WorkOrderStatus): number {
  const idx = MAIN_CHAIN.indexOf(status);
  if (idx !== -1) return idx;
  if (status === WorkOrderStatus.OnHold) return 2; // same level as InProgress
  return -1;
}

/**
 * Returns the chain index of a rollback target.
 * Only main-chain states are valid rollback targets; OnHold and Cancelled
 * return -1.
 */
function toChainIndex(status: WorkOrderStatus): number {
  return MAIN_CHAIN.indexOf(status);
}

/**
 * Attempt a forward (or side) status transition.
 *
 * Guards applied:
 *   - Transition must exist in VALID_TRANSITIONS for the given `from` state.
 *   - Any → Cancelled requires a non-empty `cancelReason`.
 *   - Ready → Paid requires `totalAmount === paidAmount`.
 */
export function transition(
  from: WorkOrderStatus,
  to: WorkOrderStatus,
  _role: EmployeeRole,
  opts?: TransitionOptions,
): TransitionResult {
  const validTargets = VALID_TRANSITIONS[from] ?? [];

  if (!validTargets.includes(to)) {
    return {
      ok: false,
      reason: `Transition from '${from}' to '${to}' is not allowed`,
    };
  }

  // Cancel reason guard
  if (to === WorkOrderStatus.Cancelled) {
    const reason = opts?.cancelReason;
    if (!reason || reason.trim() === '') {
      return {
        ok: false,
        reason: 'A non-empty cancelReason is required to cancel a work order',
      };
    }
  }

  // Zero-balance guard
  if (from === WorkOrderStatus.Ready && to === WorkOrderStatus.Paid) {
    const total = opts?.totalAmount ?? 0;
    const paid = opts?.paidAmount ?? 0;
    if (total !== paid) {
      return {
        ok: false,
        reason: `totalAmount (${total}) must equal paidAmount (${paid}) before marking as Paid`,
      };
    }
  }

  return { ok: true };
}

/**
 * Returns true when `to` is earlier in the main chain than `from`, indicating
 * the caller should attempt a rollback rather than a forward transition.
 *
 * OnHold is treated as equivalent to InProgress (index 2), matching
 * fromChainIndex() logic above. OnHold and Cancelled are never valid rollback
 * targets (not in MAIN_CHAIN), so they return false.
 */
export function isRollbackTransition(
  from: WorkOrderStatus,
  to: WorkOrderStatus,
): boolean {
  const fromIdx = fromChainIndex(from);
  const toIdx = toChainIndex(to);
  if (toIdx === -1) return false;
  if (fromIdx === -1) return false;
  return toIdx < fromIdx;
}

/**
 * Attempt an admin-only backward rollback transition.
 *
 * Guards applied:
 *   - Only ADMIN role may roll back.
 *   - A non-empty `reason` string is required.
 *   - `to` must be an earlier state in the main chain than `from`.
 */
export function rollback(
  from: WorkOrderStatus,
  to: WorkOrderStatus,
  role: EmployeeRole,
  reason: string,
): TransitionResult {
  if (role !== EmployeeRole.ADMIN) {
    return { ok: false, reason: 'Only ADMIN role may perform rollbacks' };
  }

  if (!reason || reason.trim() === '') {
    return { ok: false, reason: 'A non-empty reason is required for rollback' };
  }

  const fromIdx = fromChainIndex(from);
  const toIdx = toChainIndex(to);

  if (fromIdx === -1) {
    return {
      ok: false,
      reason: `Cannot roll back from terminal or invalid state '${from}'`,
    };
  }

  if (toIdx === -1) {
    return {
      ok: false,
      reason: `'${to}' is not a valid rollback target (must be a main-chain state)`,
    };
  }

  if (toIdx >= fromIdx) {
    return {
      ok: false,
      reason: `'${to}' is not earlier than '${from}' in the main chain`,
    };
  }

  return { ok: true };
}
