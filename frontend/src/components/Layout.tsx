import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import GlobalSearch from './GlobalSearch';

const sidebarStyle: React.CSSProperties = {
  width: '200px',
  minHeight: '100vh',
  background: '#1e293b',
  color: '#f1f5f9',
  display: 'flex',
  flexDirection: 'column',
  padding: '0',
};

const navLinkStyle: React.CSSProperties = {
  display: 'block',
  padding: '12px 20px',
  color: '#94a3b8',
  textDecoration: 'none',
  fontSize: '14px',
};

const activeLinkStyle: React.CSSProperties = {
  ...navLinkStyle,
  color: '#f1f5f9',
  background: '#334155',
};

const topBarStyle: React.CSSProperties = {
  height: '56px',
  background: '#0f172a',
  color: '#f1f5f9',
  display: 'flex',
  alignItems: 'center',
  padding: '0 24px',
  gap: '24px',
  position: 'sticky',
  top: 0,
  zIndex: 10,
};

const layoutStyle: React.CSSProperties = {
  display: 'flex',
  minHeight: '100vh',
};

const mainStyle: React.CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
};

const contentStyle: React.CSSProperties = {
  flex: 1,
  padding: '24px',
};

export default function Layout() {
  const navigate = useNavigate();

  function handleLogout() {
    localStorage.removeItem('auth_token');
    navigate('/login');
  }

  return (
    <div style={layoutStyle}>
      <nav style={sidebarStyle}>
        <div style={{ padding: '20px', fontWeight: 700, fontSize: '16px', borderBottom: '1px solid #334155' }}>
          Car Repair
        </div>
        <NavLink
          to="/customers"
          style={({ isActive }) => (isActive ? activeLinkStyle : navLinkStyle)}
        >
          Customers
        </NavLink>
        <NavLink
          to="/work-orders"
          style={({ isActive }) => (isActive ? activeLinkStyle : navLinkStyle)}
        >
          Work Orders
        </NavLink>
        <NavLink
          to="/services"
          style={({ isActive }) => (isActive ? activeLinkStyle : navLinkStyle)}
        >
          Catalog
        </NavLink>
      </nav>
      <div style={mainStyle}>
        <header style={topBarStyle}>
          <span style={{ fontWeight: 700, fontSize: '16px' }}>Car Repair Station</span>
          <GlobalSearch />
          <button
            onClick={handleLogout}
            style={{
              marginLeft: 'auto',
              padding: '6px 14px',
              borderRadius: '6px',
              border: '1px solid #475569',
              cursor: 'pointer',
              fontSize: '13px',
              background: 'transparent',
              color: '#94a3b8',
            }}
          >
            Logout
          </button>
        </header>
        <main style={contentStyle}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
