import { useState, useEffect } from 'react';
import { api } from '../api/client';
import type { Payment, WorkOrder } from '../api/types';

interface PaymentPanelProps {
  workOrder: WorkOrder;
  onUpdate: (wo: WorkOrder) => void;
}

const PAYMENT_METHODS = ['Cash', 'Card', 'Transfer'];

export default function PaymentPanel({ workOrder, onUpdate }: PaymentPanelProps) {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api.workOrders
      .payments(workOrder.id)
      .then((data) => {
        setPayments(data);
        setLoading(false);
      })
      .catch((err: Error) => {
        setError(err.message);
        setLoading(false);
      });
  }, [workOrder.id]);

  const remaining = workOrder.totalAmount - workOrder.paidAmount;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amountNum = parseFloat(amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      setSubmitError('Amount must be a positive number.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const payment = await api.workOrders.recordPayment(workOrder.id, { amount: amountNum, method });
      setPayments((prev) => [...prev, payment]);
      setAmount('');
      // Refresh work order to get updated paidAmount
      const updatedWo = await api.workOrders.get(workOrder.id);
      onUpdate(updatedWo);
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to record payment');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>Payments</h3>

      <div style={{ marginBottom: '16px', fontSize: '14px' }}>
        <span style={{ color: '#64748b' }}>Total: </span>
        <strong>${workOrder.totalAmount.toFixed(2)}</strong>
        <span style={{ marginLeft: '16px', color: '#64748b' }}>Paid: </span>
        <strong style={{ color: '#059669' }}>${workOrder.paidAmount.toFixed(2)}</strong>
        <span style={{ marginLeft: '16px', color: '#64748b' }}>Remaining: </span>
        <strong style={{ color: remaining > 0 ? '#ef4444' : '#059669' }}>
          ${remaining.toFixed(2)}
        </strong>
      </div>

      {loading && <p style={{ color: '#94a3b8' }}>Loading payments...</p>}
      {error && <p style={{ color: '#ef4444' }}>Error: {error}</p>}

      {!loading && !error && (
        <>
          {payments.length === 0 ? (
            <p style={{ color: '#94a3b8', fontSize: '14px', marginBottom: '16px' }}>No payments recorded.</p>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', marginBottom: '16px' }}>
              <thead style={{ background: '#f8fafc' }}>
                <tr>
                  <th style={thStyle}>Amount</th>
                  <th style={thStyle}>Method</th>
                  <th style={thStyle}>Date</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                    <td style={tdStyle}>${p.amount.toFixed(2)}</td>
                    <td style={tdStyle}>{p.method}</td>
                    <td style={tdStyle}>{new Date(p.paidAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div>
              <label style={{ fontSize: '12px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Amount</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                aria-label="Payment amount"
                style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px', width: '120px' }}
              />
            </div>
            <div>
              <label style={{ fontSize: '12px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                aria-label="Payment method"
                style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '14px' }}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={submitting}
              style={{
                padding: '8px 16px',
                borderRadius: '6px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500,
                background: '#3b82f6',
                color: '#fff',
                opacity: submitting ? 0.7 : 1,
              }}
            >
              {submitting ? 'Recording...' : 'Record Payment'}
            </button>
          </form>
          {submitError && <p style={{ color: '#ef4444', fontSize: '14px', marginTop: '8px' }}>{submitError}</p>}
        </>
      )}
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: '8px 12px',
  textAlign: 'left',
  fontSize: '12px',
  fontWeight: 600,
  color: '#64748b',
};

const tdStyle: React.CSSProperties = {
  padding: '8px 12px',
  color: '#1e293b',
};
