import { useState } from 'react';
import { api } from '../api/client';
import type { WorkOrder, WorkOrderStatus } from '../api/types';

interface StatusTransitionPanelProps {
  workOrder: WorkOrder;
  onUpdate: (wo: WorkOrder) => void;
}

const VALID_NEXT_STATES: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  Appointment: ['WorkOrder', 'Cancelled'],
  WorkOrder: ['InProgress', 'Cancelled'],
  InProgress: ['OnHold', 'Ready'],
  OnHold: ['InProgress'],
  Ready: ['Paid'],
  Paid: ['Closed'],
  Closed: [],
  Cancelled: [],
};

export default function StatusTransitionPanel({ workOrder, onUpdate }: StatusTransitionPanelProps) {
  const [pending, setPending] = useState<WorkOrderStatus | null>(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validNextStates = VALID_NEXT_STATES[workOrder.status] ?? [];

  function handleButtonClick(nextStatus: WorkOrderStatus) {
    setPending(nextStatus);
    setReason('');
    setError(null);
  }

  function handleCancel() {
    setPending(null);
    setReason('');
    setError(null);
  }

  async function handleConfirm() {
    if (!pending) return;
    setLoading(true);
    setError(null);
    try {
      const body: { status: string; cancelReason?: string; reason?: string } = { status: pending };
      if (pending === 'Cancelled') {
        body.cancelReason = reason;
      }
      const updated = await api.workOrders.updateStatus(workOrder.id, body);
      onUpdate(updated);
      setPending(null);
      setReason('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setLoading(false);
    }
  }

  if (validNextStates.length === 0) {
    return (
      <div>
        <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>Status Transitions</h3>
        <p style={{ fontSize: '14px', color: '#64748b', marginBottom: '8px' }}>
          Current status: <strong>{workOrder.status}</strong>
        </p>
        <p style={{ color: '#94a3b8' }}>No further transitions available (terminal state).</p>
      </div>
    );
  }

  return (
    <div>
      <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>Status Transitions</h3>
      <p style={{ fontSize: '14px', color: '#64748b', marginBottom: '12px' }}>
        Current status: <strong>{workOrder.status}</strong>
      </p>

      {!pending && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {validNextStates.map((nextStatus) => (
            <button
              key={nextStatus}
              onClick={() => handleButtonClick(nextStatus)}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500,
                background: nextStatus === 'Cancelled' ? '#ef4444' : '#3b82f6',
                color: '#fff',
              }}
            >
              {nextStatus}
            </button>
          ))}
        </div>
      )}

      {pending && (
        <div style={{ marginTop: '12px' }}>
          <p style={{ fontSize: '14px', marginBottom: '8px' }}>
            Transition to: <strong>{pending}</strong>
          </p>

          {pending === 'Cancelled' && (
            <div style={{ marginBottom: '12px' }}>
              <label style={{ fontSize: '14px', display: 'block', marginBottom: '4px' }}>
                Cancel reason <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Enter reason for cancellation..."
                aria-label="Cancel reason"
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          )}

          {error && <p style={{ color: '#ef4444', fontSize: '14px', marginBottom: '8px' }}>{error}</p>}

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={handleConfirm}
              disabled={loading || (pending === 'Cancelled' && !reason.trim())}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500,
                background: '#10b981',
                color: '#fff',
                opacity: loading ? 0.7 : 1,
              }}
            >
              {loading ? 'Processing...' : 'Confirm'}
            </button>
            <button
              onClick={handleCancel}
              disabled={loading}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                cursor: 'pointer',
                fontSize: '14px',
                background: '#fff',
                color: '#1e293b',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
