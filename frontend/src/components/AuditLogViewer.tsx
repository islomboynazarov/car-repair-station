import { useState, useEffect } from 'react';
import { api } from '../api/client';
import type { AuditLog } from '../api/types';

interface AuditLogViewerProps {
  workOrderId: string;
  refreshKey?: number;
}

export default function AuditLogViewer({ workOrderId, refreshKey }: AuditLogViewerProps) {
  const [entries, setEntries] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api.workOrders
      .auditLog(workOrderId)
      .then((data) => {
        const sorted = [...data].sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
        setEntries(sorted);
        setLoading(false);
      })
      .catch((err: Error) => {
        setError(err.message);
        setLoading(false);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workOrderId, refreshKey]);

  if (loading) return <p style={{ color: '#94a3b8' }}>Loading audit log...</p>;
  if (error) return <p style={{ color: '#ef4444' }}>Error: {error}</p>;

  return (
    <div>
      <h3 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>Audit Log</h3>
      {entries.length === 0 ? (
        <p style={{ color: '#94a3b8' }}>No audit log entries.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead style={{ background: '#f8fafc' }}>
            <tr>
              <th style={thStyle}>Action</th>
              <th style={thStyle}>From</th>
              <th style={thStyle}>To</th>
              <th style={thStyle}>Reason</th>
              <th style={thStyle}>Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                <td style={tdStyle}>{entry.action}</td>
                <td style={tdStyle}>{entry.fromValue ?? '—'}</td>
                <td style={tdStyle}>{entry.toValue ?? '—'}</td>
                <td style={tdStyle}>{entry.reason ?? '—'}</td>
                <td style={tdStyle}>{new Date(entry.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
