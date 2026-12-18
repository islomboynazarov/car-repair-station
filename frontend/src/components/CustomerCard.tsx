import { Link } from 'react-router-dom';
import type { Customer } from '../api/types';

interface CustomerCardProps {
  customer: Customer;
}

const cardStyle: React.CSSProperties = {
  border: '1px solid #e2e8f0',
  borderRadius: '8px',
  padding: '16px',
  marginBottom: '12px',
  background: '#fff',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
};

const nameStyle: React.CSSProperties = {
  fontWeight: 600,
  fontSize: '16px',
  color: '#1e293b',
};

const metaStyle: React.CSSProperties = {
  fontSize: '14px',
  color: '#64748b',
  marginTop: '4px',
};

const linkStyle: React.CSSProperties = {
  fontSize: '14px',
  color: '#3b82f6',
  textDecoration: 'none',
};

export default function CustomerCard({ customer }: CustomerCardProps) {
  const vehicleCount = customer.vehicles ? customer.vehicles.length : 0;

  return (
    <div style={cardStyle}>
      <div>
        <div style={nameStyle}>{customer.fullName}</div>
        <div style={metaStyle}>
          {customer.phone}
          {customer.email ? ` · ${customer.email}` : ''}
        </div>
        <div style={metaStyle}>
          {vehicleCount} vehicle{vehicleCount !== 1 ? 's' : ''}
        </div>
      </div>
      <Link to={`/customers/${customer.id}`} style={linkStyle}>
        View Details
      </Link>
    </div>
  );
}
