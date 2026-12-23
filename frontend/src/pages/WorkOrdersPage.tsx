import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { WorkOrder, WorkOrderStatus } from '../api/types';

const ALL_STATUSES: WorkOrderStatus[] = [
  'Appointment',
  'WorkOrder',
  'InProgress',
  'OnHold',
  'Ready',
  'Paid',
  'Closed',
  'Cancelled',
];

const statusBadgeStyle = (status: string): React.CSSProperties => {
  const colorMap: Record<string, string> = {
    Appointment: '#6366f1',
    WorkOrder: '#0ea5e9',
    InProgress: '#f59e0b',
    OnHold: '#f97316',
    Ready: '#10b981',
    Paid: '#059669',
    Closed: '#64748b',
    Cancelled: '#ef4444',
  };
  return {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: '12px',
    fontSize: '12px',
    fontWeight: 600,
    color: '#fff',
    background: colorMap[status] ?? '#64748b',
  };
};

export default function WorkOrdersPage() {
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');

  useEffect(() => {
    setLoading(true);
    setError(null);
    const filters: { status?: string; from?: string; to?: string } = {};
    if (statusFilter) filters.status = statusFilter;
    if (fromFilter) filters.from = fromFilter;
    if (toFilter) filters.to = toFilter;
    api.workOrders
      .list(filters)
      .then((data) => {
        setWorkOrders(data);
        setLoading(false);
      })
      .catch((err: Error) => {
        setError(err.message);
        setLoading(false);
      });
  }, [statusFilter, fromFilter, toFilter]);

  const filtered = searchFilter
    ? workOrders.filter((wo) => {
        const q = searchFilter.toLowerCase();
        const vehicleLabel = wo.vehicle
          ? `${wo.vehicle.year} ${wo.vehicle.make} ${wo.vehicle.model}`.toLowerCase()
          : wo.vehicleId.toLowerCase();
        const mechanicLabel = wo.mechanic?.fullName?.toLowerCase() ?? wo.mechanicId?.toLowerCase() ?? '';
        return vehicleLabel.includes(q) || mechanicLabel.includes(q);
      })
    : workOrders;

  return (
    <div style={{ padding: '24px' }}>
      <h1 style={{ marginBottom: '24px', fontSize: '24px', fontWeight: 700 }}>Work Orders</h1>

      <div style={{ display: 'flex', gap: '12px', marginBottom: '24px', flexWrap: 'wrap' }}>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          {ALL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <input
          type="date"
          value={fromFilter}
          onChange={(e) => setFromFilter(e.target.value)}
          style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
          aria-label="From date"
        />

        <input
          type="date"
          value={toFilter}
          onChange={(e) => setToFilter(e.target.value)}
          style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
          aria-label="To date"
        />

        <input
          type="text"
          placeholder="Search vehicle / mechanic..."
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          style={{ padding: '8px 12px', borderRadius: '6px', border: '1px solid #cbd5e1', minWidth: '200px' }}
          aria-label="Search"
        />
      </div>

      {loading && <p style={{ color: '#94a3b8' }}>Loading work orders...</p>}
      {error && <p style={{ color: '#ef4444' }}>Error: {error}</p>}

      {!loading && !error && (
        <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', borderRadius: '8px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.1)' }}>
          <thead style={{ background: '#f8fafc' }}>
            <tr>
              <th style={thStyle}>ID</th>
              <th style={thStyle}>Vehicle</th>
              <th style={thStyle}>Status</th>
              <th style={thStyle}>Intake Date</th>
              <th style={thStyle}>Total Amount</th>
              <th style={thStyle}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: '#94a3b8' }}>
                  No work orders found.
                </td>
              </tr>
            ) : (
              filtered.map((wo) => (
                <tr key={wo.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                  <td style={tdStyle}>{wo.id.slice(0, 8)}</td>
                  <td style={tdStyle}>
                    {wo.vehicle
                      ? `${wo.vehicle.year} ${wo.vehicle.make} ${wo.vehicle.model}`
                      : wo.vehicleId.slice(0, 8)}
                  </td>
                  <td style={tdStyle}>
                    <span style={statusBadgeStyle(wo.status)}>{wo.status}</span>
                  </td>
                  <td style={tdStyle}>{new Date(wo.intakeDate).toLocaleDateString()}</td>
                  <td style={tdStyle}>${wo.totalAmount.toFixed(2)}</td>
                  <td style={tdStyle}>
                    <Link to={`/work-orders/${wo.id}`} style={{ color: '#3b82f6', textDecoration: 'none', fontSize: '14px' }}>
                      View
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: '12px 16px',
  textAlign: 'left',
  fontSize: '12px',
  fontWeight: 600,
  color: '#64748b',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
};

const tdStyle: React.CSSProperties = {
  padding: '12px 16px',
  fontSize: '14px',
  color: '#1e293b',
};
