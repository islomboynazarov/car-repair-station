import type { WorkOrder } from '../api/types';

interface VisitTimelineProps {
  workOrders: WorkOrder[];
}

const containerStyle: React.CSSProperties = {
  listStyle: 'none',
  padding: 0,
  margin: 0,
};

const itemStyle: React.CSSProperties = {
  borderLeft: '3px solid #3b82f6',
  paddingLeft: '16px',
  marginBottom: '16px',
  position: 'relative',
};

const dotStyle: React.CSSProperties = {
  width: '10px',
  height: '10px',
  borderRadius: '50%',
  background: '#3b82f6',
  position: 'absolute',
  left: '-6px',
  top: '4px',
};

const dateStyle: React.CSSProperties = {
  fontSize: '12px',
  color: '#94a3b8',
};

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
    marginLeft: '8px',
  };
};

const complaintStyle: React.CSSProperties = {
  fontSize: '14px',
  color: '#1e293b',
  marginTop: '4px',
};

export default function VisitTimeline({ workOrders }: VisitTimelineProps) {
  if (workOrders.length === 0) {
    return <p style={{ color: '#94a3b8' }}>No visits recorded.</p>;
  }

  return (
    <ul style={containerStyle}>
      {workOrders.map((wo) => (
        <li key={wo.id} style={itemStyle}>
          <div style={dotStyle} />
          <div style={dateStyle}>
            {new Date(wo.intakeDate).toLocaleDateString()}
            <span style={statusBadgeStyle(wo.status)}>{wo.status}</span>
          </div>
          <div style={complaintStyle}>{wo.complaint}</div>
          <div style={{ fontSize: '13px', color: '#64748b', marginTop: '2px' }}>
            Total: ${wo.totalAmount.toFixed(2)}
          </div>
        </li>
      ))}
    </ul>
  );
}
