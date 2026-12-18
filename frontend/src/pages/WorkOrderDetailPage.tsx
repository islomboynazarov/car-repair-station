import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api/client';
import type { WorkOrder } from '../api/types';
import LineItemsEditor from '../components/LineItemsEditor';
import StatusTransitionPanel from '../components/StatusTransitionPanel';
import PaymentPanel from '../components/PaymentPanel';
import AuditLogViewer from '../components/AuditLogViewer';

const sectionStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: '8px',
  padding: '24px',
  boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
  marginBottom: '24px',
};

export default function WorkOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [workOrder, setWorkOrder] = useState<WorkOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    api.workOrders
      .get(id)
      .then((data) => {
        setWorkOrder(data);
        setLoading(false);
      })
      .catch((err: Error) => {
        setError(err.message);
        setLoading(false);
      });
  }, [id]);

  function handleUpdate(updated: WorkOrder) {
    setWorkOrder(updated);
  }

  if (loading) return <div style={{ padding: '24px', color: '#94a3b8' }}>Loading work order...</div>;
  if (error) return <div style={{ padding: '24px', color: '#ef4444' }}>Error: {error}</div>;
  if (!workOrder) return <div style={{ padding: '24px', color: '#94a3b8' }}>Work order not found.</div>;

  return (
    <div style={{ padding: '24px', maxWidth: '960px' }}>
      <div style={{ marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <Link to="/work-orders" style={{ color: '#64748b', textDecoration: 'none', fontSize: '14px' }}>
          ← Work Orders
        </Link>
        <h1 style={{ fontSize: '20px', fontWeight: 700 }}>Work Order #{workOrder.id.slice(0, 8)}</h1>
      </div>

      <div style={sectionStyle}>
        <h2 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '16px' }}>Details</h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', fontSize: '14px' }}>
          <div>
            <span style={{ color: '#64748b' }}>Vehicle: </span>
            <Link to={`/vehicles/${workOrder.vehicleId}`} style={{ color: '#3b82f6', textDecoration: 'none' }}>
              {workOrder.vehicleId.slice(0, 8)}
            </Link>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Advisor: </span>
            <span>{workOrder.advisorId.slice(0, 8)}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Mechanic: </span>
            <span>{workOrder.mechanicId ? workOrder.mechanicId.slice(0, 8) : '—'}</span>
          </div>
          <div>
            <span style={{ color: '#64748b' }}>Intake Date: </span>
            <span>{new Date(workOrder.intakeDate).toLocaleDateString()}</span>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <span style={{ color: '#64748b' }}>Complaint: </span>
            <span>{workOrder.complaint}</span>
          </div>
          {workOrder.diagnosticNotes && (
            <div style={{ gridColumn: '1 / -1' }}>
              <span style={{ color: '#64748b' }}>Diagnostic Notes: </span>
              <span>{workOrder.diagnosticNotes}</span>
            </div>
          )}
          {workOrder.cancelReason && (
            <div style={{ gridColumn: '1 / -1' }}>
              <span style={{ color: '#ef4444' }}>Cancel Reason: </span>
              <span>{workOrder.cancelReason}</span>
            </div>
          )}
        </div>
      </div>

      <div style={sectionStyle}>
        <StatusTransitionPanel workOrder={workOrder} onUpdate={handleUpdate} />
      </div>

      <div style={sectionStyle}>
        <LineItemsEditor workOrder={workOrder} onUpdate={handleUpdate} />
      </div>

      <div style={sectionStyle}>
        <PaymentPanel workOrder={workOrder} onUpdate={handleUpdate} />
      </div>

      <div style={sectionStyle}>
        <AuditLogViewer workOrderId={workOrder.id} />
      </div>
    </div>
  );
}
