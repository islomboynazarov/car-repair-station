import { useState, useEffect } from 'react';
import { api } from '../api/client';
import type { Customer } from '../api/types';
import CustomerCard from '../components/CustomerCard';

const pageStyle: React.CSSProperties = {
  maxWidth: '800px',
};

const headingStyle: React.CSSProperties = {
  fontSize: '24px',
  fontWeight: 700,
  color: '#1e293b',
  marginBottom: '16px',
};

const searchInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 14px',
  fontSize: '14px',
  border: '1px solid #cbd5e1',
  borderRadius: '6px',
  marginBottom: '20px',
  boxSizing: 'border-box',
};

const errorStyle: React.CSSProperties = {
  color: '#ef4444',
  padding: '12px',
  background: '#fef2f2',
  borderRadius: '6px',
  marginBottom: '16px',
};

export default function CustomersPage() {
  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [displayCustomers, setDisplayCustomers] = useState<Customer[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api.customers
      .list()
      .then((customers) => {
        setAllCustomers(customers);
        setDisplayCustomers(customers);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load customers.');
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (searchQuery.length < 2) {
      setDisplayCustomers(allCustomers);
      return;
    }

    setSearching(true);
    api.customers
      .search(searchQuery)
      .then((results) => {
        setDisplayCustomers(results);
      })
      .catch(() => {
        setDisplayCustomers(allCustomers);
      })
      .finally(() => {
        setSearching(false);
      });
  }, [searchQuery, allCustomers]);

  return (
    <div style={pageStyle}>
      <h1 style={headingStyle}>Customers</h1>
      <input
        type="text"
        placeholder="Search by name or phone..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        style={searchInputStyle}
        aria-label="Search customers"
      />
      {error && <div style={errorStyle}>{error}</div>}
      {loading ? (
        <p>Loading customers...</p>
      ) : searching ? (
        <p>Searching...</p>
      ) : displayCustomers.length === 0 ? (
        <p style={{ color: '#94a3b8' }}>No customers found.</p>
      ) : (
        <div>
          {displayCustomers.map((customer) => (
            <CustomerCard key={customer.id} customer={customer} />
          ))}
        </div>
      )}
    </div>
  );
}
