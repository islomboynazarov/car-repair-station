import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Vehicle, WorkOrder } from '../api/types';

const headingStyle: React.CSSProperties = {
  fontSize: '24px',
  fontWeight: 700,
  color: '#1e293b',
  marginBottom: '8px',
};

const metaStyle: React.CSSProperties = {
  fontSize: '14px',
  color: '#64748b',
  marginBottom: '4px',
};

const sectionHeadingStyle: React.CSSProperties = {
  fontSize: '18px',
  fontWeight: 600,
  color: '#1e293b',
  marginTop: '28px',
  marginBottom: '12px',
};

const errorStyle: React.CSSProperties = {
  color: '#ef4444',
  padding: '12px',
  background: '#fef2f2',
  borderRadius: '6px',
};

const backLinkStyle: React.CSSProperties = {
  fontSize: '14px',
  color: '#3b82f6',
  textDecoration: 'none',
  display: 'inline-block',
  marginBottom: '16px',
};

const workOrderCardStyle: React.CSSProperties = {
  border: '1px solid #e2e8f0',
  borderRadius: '8px',
  padding: '16px',
  marginBottom: '12px',
  background: '#fff',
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
  };
};

export default function VehicleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!id) return;

    setLoading(true);
    setError(null);
    setNotFound(false);

    Promise.all([api.vehicles.get(id), api.vehicles.history(id)])
      .then(([veh, history]) => {
        setVehicle(veh);
        // Sort descending by intakeDate (most recent first)
        const sorted = [...history].sort(
          (a, b) =>
            new Date(b.intakeDate).getTime() - new Date(a.intakeDate).getTime()
        );
        setWorkOrders(sorted);
      })
      .catch((err: unknown) => {
        const status = (err as { status?: number }).status;
        if (status === 404) {
          setNotFound(true);
        } else {
          setError(err instanceof Error ? err.message : 'Failed to load vehicle.');
        }
      })
      .finally(() => {
        setLoading(false);
      });
  }, [id]);

  if (loading) {
    return <p>Loading vehicle details...</p>;
  }

  if (notFound) {
    return (
      <div>
        <p style={{ color: '#ef4444' }}>Vehicle not found.</p>
      </div>
    );
  }

  if (error) {
    return <div style={errorStyle}>{error}</div>;
  }

  if (!vehicle) return null;

  return (
    <div style={{ maxWidth: '800px' }}>
      <Link to={`/customers/${vehicle.customerId}`} style={backLinkStyle}>
        &larr; Back to Customer
      </Link>
      <h1 style={headingStyle}>
        {vehicle.year} {vehicle.make} {vehicle.model}
      </h1>
      <div style={metaStyle}>VIN: {vehicle.vin}</div>
      <div style={metaStyle}>License Plate: {vehicle.licensePlate}</div>
      <div style={metaStyle}>Color: {vehicle.color}</div>
      <div style={metaStyle}>Mileage: {vehicle.mileage.toLocaleString()} mi</div>

      <h2 style={sectionHeadingStyle}>
        Service History ({workOrders.length} visit{workOrders.length !== 1 ? 's' : ''})
      </h2>
      {workOrders.length === 0 ? (
        <p style={{ color: '#94a3b8' }}>No service history yet.</p>
      ) : (
        workOrders.map((wo) => (
          <div key={wo.id} style={workOrderCardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <span style={{ fontSize: '14px', color: '#94a3b8' }}>
                {new Date(wo.intakeDate).toLocaleDateString()}
              </span>
              <span style={statusBadgeStyle(wo.status)}>{wo.status}</span>
            </div>
            <div style={{ marginTop: '8px', fontSize: '14px', color: '#1e293b' }}>
              {wo.complaint}
            </div>
            <div style={{ marginTop: '6px', fontSize: '13px', color: '#64748b' }}>
              Total: ${wo.totalAmount.toFixed(2)}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
