import { Link } from 'react-router-dom';
import type { Vehicle } from '../api/types';

interface VehicleCardProps {
  vehicle: Vehicle;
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

const titleStyle: React.CSSProperties = {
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

export default function VehicleCard({ vehicle }: VehicleCardProps) {
  return (
    <div style={cardStyle}>
      <div>
        <div style={titleStyle}>
          {vehicle.year} {vehicle.make} {vehicle.model}
        </div>
        <div style={metaStyle}>VIN: {vehicle.vin}</div>
        <div style={metaStyle}>Plate: {vehicle.licensePlate}</div>
      </div>
      <Link to={`/vehicles/${vehicle.id}`} style={linkStyle}>
        View History
      </Link>
    </div>
  );
}
