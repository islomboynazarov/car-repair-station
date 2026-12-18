import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Customer, WorkOrder } from '../api/types';
import VehicleCard from '../components/VehicleCard';
import VisitTimeline from '../components/VisitTimeline';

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

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!id) return;

    setLoading(true);
    setError(null);
    setNotFound(false);

    api.customers
      .get(id)
      .then(async (cust) => {
        setCustomer(cust);

        // Fetch work order history for each vehicle
        const vehicles = cust.vehicles ?? [];
        const historyPromises = vehicles.map((v) =>
          api.vehicles.history(v.id).catch(() => [] as WorkOrder[])
        );
        const histories = await Promise.all(historyPromises);
        const allOrders = histories
          .flat()
          .sort(
            (a, b) =>
              new Date(a.intakeDate).getTime() - new Date(b.intakeDate).getTime()
          );
        setWorkOrders(allOrders);
      })
      .catch((err: unknown) => {
        const status = (err as { status?: number }).status;
        if (status === 404) {
          setNotFound(true);
        } else {
          setError(err instanceof Error ? err.message : 'Failed to load customer.');
        }
      })
      .finally(() => {
        setLoading(false);
      });
  }, [id]);

  if (loading) {
    return <p>Loading customer details...</p>;
  }

  if (notFound) {
    return (
      <div>
        <Link to="/customers" style={backLinkStyle}>
          &larr; Back to Customers
        </Link>
        <p style={{ color: '#ef4444' }}>Customer not found.</p>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <Link to="/customers" style={backLinkStyle}>
          &larr; Back to Customers
        </Link>
        <div style={errorStyle}>{error}</div>
      </div>
    );
  }

  if (!customer) return null;

  const vehicles = customer.vehicles ?? [];

  return (
    <div style={{ maxWidth: '800px' }}>
      <Link to="/customers" style={backLinkStyle}>
        &larr; Back to Customers
      </Link>
      <h1 style={headingStyle}>{customer.fullName}</h1>
      <div style={metaStyle}>Phone: {customer.phone}</div>
      {customer.email && <div style={metaStyle}>Email: {customer.email}</div>}
      <div style={metaStyle}>
        Member since: {new Date(customer.createdAt).toLocaleDateString()}
      </div>

      <h2 style={sectionHeadingStyle}>
        Vehicles ({vehicles.length})
      </h2>
      {vehicles.length === 0 ? (
        <p style={{ color: '#94a3b8' }}>No vehicles registered.</p>
      ) : (
        vehicles.map((vehicle) => (
          <VehicleCard key={vehicle.id} vehicle={vehicle} />
        ))
      )}

      <h2 style={sectionHeadingStyle}>Visit History</h2>
      <VisitTimeline workOrders={workOrders} />
    </div>
  );
}
