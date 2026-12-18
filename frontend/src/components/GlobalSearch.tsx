import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { Customer, Vehicle } from '../api/types';

interface SearchResults {
  customers: Customer[];
  vehicles: Vehicle[];
}

const containerStyle: React.CSSProperties = {
  position: 'relative',
  flex: 1,
  maxWidth: '400px',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 12px',
  borderRadius: '6px',
  border: '1px solid #475569',
  background: '#1e293b',
  color: '#f1f5f9',
  fontSize: '14px',
  outline: 'none',
  boxSizing: 'border-box',
};

const dropdownStyle: React.CSSProperties = {
  position: 'absolute',
  top: '100%',
  left: 0,
  right: 0,
  background: '#1e293b',
  border: '1px solid #475569',
  borderRadius: '6px',
  marginTop: '4px',
  maxHeight: '300px',
  overflowY: 'auto',
  zIndex: 100,
};

const dropdownItemStyle: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: '13px',
  color: '#f1f5f9',
  borderBottom: '1px solid #334155',
  cursor: 'default',
};

const sectionHeaderStyle: React.CSSProperties = {
  padding: '6px 12px',
  fontSize: '11px',
  color: '#64748b',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  background: '#0f172a',
};

export default function GlobalSearch() {
  const [inputValue, setInputValue] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (inputValue.length < 3) {
      setResults(null);
      return;
    }

    const timer = setTimeout(() => {
      setLoading(true);
      api
        .search(inputValue)
        .then((data) => {
          setResults(data);
        })
        .catch((err: unknown) => {
          console.error('Search error:', err);
        })
        .finally(() => {
          setLoading(false);
        });
    }, 300);

    return () => clearTimeout(timer);
  }, [inputValue]);

  const hasResults =
    results !== null &&
    (results.customers.length > 0 || results.vehicles.length > 0);

  const showDropdown = inputValue.length >= 3 && (loading || hasResults || results !== null);

  return (
    <div style={containerStyle}>
      <input
        type="text"
        value={inputValue}
        onChange={(e) => setInputValue(e.target.value)}
        placeholder="Search customers, vehicles..."
        style={inputStyle}
        aria-label="Global search"
      />
      {showDropdown && (
        <div style={dropdownStyle}>
          {loading && (
            <div style={dropdownItemStyle}>Searching...</div>
          )}
          {!loading && results !== null && results.customers.length === 0 && results.vehicles.length === 0 && (
            <div style={dropdownItemStyle}>No results found</div>
          )}
          {!loading && results !== null && results.customers.length > 0 && (
            <>
              <div style={sectionHeaderStyle}>Customers</div>
              {results.customers.map((c) => (
                <div
                  key={c.id}
                  style={{ ...dropdownItemStyle, cursor: 'pointer' }}
                  onClick={() => {
                    setInputValue('');
                    setResults(null);
                    navigate(`/customers/${c.id}`);
                  }}
                >
                  {c.fullName} &mdash; {c.phone}
                </div>
              ))}
            </>
          )}
          {!loading && results !== null && results.vehicles.length > 0 && (
            <>
              <div style={sectionHeaderStyle}>Vehicles</div>
              {results.vehicles.map((v) => (
                <div
                  key={v.id}
                  style={{ ...dropdownItemStyle, cursor: 'pointer' }}
                  onClick={() => {
                    setInputValue('');
                    setResults(null);
                    navigate(`/vehicles/${v.id}`);
                  }}
                >
                  {v.year} {v.make} {v.model} &mdash; {v.licensePlate}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
