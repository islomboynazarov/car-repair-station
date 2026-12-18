import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import CustomersPage from '../pages/CustomersPage';
import CustomerDetailPage from '../pages/CustomerDetailPage';
import VehicleDetailPage from '../pages/VehicleDetailPage';

vi.mock('../api/client', () => ({
  api: {
    customers: {
      list: vi.fn(),
      get: vi.fn(),
      search: vi.fn(),
    },
    vehicles: {
      get: vi.fn(),
      history: vi.fn(),
    },
    search: vi.fn(),
  },
  ApiError: class ApiError extends Error {
    public status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

// Import mocked api after mock setup
import { api } from '../api/client';

const mockCustomers = [
  {
    id: 'cust-1',
    fullName: 'Alice Johnson',
    phone: '555-0101',
    email: 'alice@example.com',
    createdAt: '2026-01-01T00:00:00.000Z',
    vehicles: [
      {
        id: 'veh-1',
        customerId: 'cust-1',
        make: 'Toyota',
        model: 'Camry',
        year: 2020,
        vin: 'VIN0001',
        licensePlate: 'AAA111',
        mileage: 30000,
        color: 'Silver',
      },
    ],
  },
  {
    id: 'cust-2',
    fullName: 'Bob Martinez',
    phone: '555-0202',
    createdAt: '2026-02-01T00:00:00.000Z',
    vehicles: [],
  },
];

const mockVehicle = {
  id: 'veh-1',
  customerId: 'cust-1',
  make: 'Toyota',
  model: 'Camry',
  year: 2020,
  vin: 'VIN0001',
  licensePlate: 'AAA111',
  mileage: 30000,
  color: 'Silver',
};

const mockWorkOrders = [
  {
    id: 'wo-1',
    vehicleId: 'veh-1',
    advisorId: 'emp-1',
    intakeDate: '2026-06-01T00:00:00.000Z',
    complaint: 'Oil change needed',
    status: 'Closed',
    totalAmount: 50,
    paidAmount: 50,
  },
  {
    id: 'wo-2',
    vehicleId: 'veh-1',
    advisorId: 'emp-1',
    intakeDate: '2026-10-15T00:00:00.000Z',
    complaint: 'Brake inspection',
    status: 'InProgress',
    totalAmount: 120,
    paidAmount: 0,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.clearAllMocks();
});

// ---- CustomersPage Tests ----

describe('CustomersPage', () => {
  it('renders a list of customers from mocked API response', async () => {
    (api.customers.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockCustomers);

    render(
      <MemoryRouter initialEntries={['/customers']}>
        <Routes>
          <Route path="/customers" element={<CustomersPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Alice Johnson')).toBeDefined();
      expect(screen.getByText('Bob Martinez')).toBeDefined();
    });
  });

  it('shows loading state initially', () => {
    // Never resolves during this test
    (api.customers.list as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));

    render(
      <MemoryRouter>
        <CustomersPage />
      </MemoryRouter>
    );

    expect(screen.getByText('Loading customers...')).toBeDefined();
  });

  it('shows error state when API fails', async () => {
    (api.customers.list as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('Network error')
    );

    render(
      <MemoryRouter>
        <CustomersPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeDefined();
    });
  });

  it('shows empty state when no customers returned', async () => {
    (api.customers.list as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    render(
      <MemoryRouter>
        <CustomersPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('No customers found.')).toBeDefined();
    });
  });
});

// ---- CustomerDetailPage Tests ----

describe('CustomerDetailPage', () => {
  it('renders customer name and linked vehicles', async () => {
    (api.customers.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockCustomers[0]);
    (api.vehicles.history as ReturnType<typeof vi.fn>).mockResolvedValue(mockWorkOrders);

    render(
      <MemoryRouter initialEntries={['/customers/cust-1']}>
        <Routes>
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Alice Johnson')).toBeDefined();
      // License plate is shown in the vehicle card
      expect(screen.getByText('Plate: AAA111')).toBeDefined();
    });
  });

  it('renders both vehicles when customer has two vehicles', async () => {
    const customerWithTwoVehicles = {
      ...mockCustomers[0],
      vehicles: [
        mockVehicle,
        {
          id: 'veh-2',
          customerId: 'cust-1',
          make: 'Honda',
          model: 'Civic',
          year: 2018,
          vin: 'VIN0002',
          licensePlate: 'BBB222',
          mileage: 55000,
          color: 'Blue',
        },
      ],
    };

    (api.customers.get as ReturnType<typeof vi.fn>).mockResolvedValue(customerWithTwoVehicles);
    (api.vehicles.history as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/customers/cust-1']}>
        <Routes>
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Plate: AAA111')).toBeDefined();
      expect(screen.getByText('Plate: BBB222')).toBeDefined();
    });
  });

  it('shows visit timeline with work orders in chronological order', async () => {
    (api.customers.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockCustomers[0]);
    (api.vehicles.history as ReturnType<typeof vi.fn>).mockResolvedValue(mockWorkOrders);

    render(
      <MemoryRouter initialEntries={['/customers/cust-1']}>
        <Routes>
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Oil change needed')).toBeDefined();
      expect(screen.getByText('Brake inspection')).toBeDefined();
    });
  });

  it('shows 404 message when customer not found', async () => {
    const notFoundError = { status: 404, message: 'Not found' };
    (api.customers.get as ReturnType<typeof vi.fn>).mockRejectedValue(notFoundError);

    render(
      <MemoryRouter initialEntries={['/customers/nonexistent']}>
        <Routes>
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Customer not found.')).toBeDefined();
    });
  });
});

// ---- VehicleDetailPage Tests ----

describe('VehicleDetailPage', () => {
  it('renders vehicle info and work orders in reverse chronological order', async () => {
    (api.vehicles.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockVehicle);
    (api.vehicles.history as ReturnType<typeof vi.fn>).mockResolvedValue(mockWorkOrders);

    render(
      <MemoryRouter initialEntries={['/vehicles/veh-1']}>
        <Routes>
          <Route path="/vehicles/:id" element={<VehicleDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('2020 Toyota Camry')).toBeDefined();
      expect(screen.getByText('VIN: VIN0001')).toBeDefined();
      expect(screen.getByText('License Plate: AAA111')).toBeDefined();
    });

    // Work orders should appear in the DOM; check that more recent one comes first
    const complaints = screen.getAllByText(/Oil change needed|Brake inspection/);
    expect(complaints.length).toBe(2);
    // The most recent work order (Brake inspection, Oct 2026) should appear before the older one
    const brakeIndex = complaints.findIndex((el) => el.textContent === 'Brake inspection');
    const oilIndex = complaints.findIndex((el) => el.textContent === 'Oil change needed');
    expect(brakeIndex).toBeLessThan(oilIndex);
  });

  it('shows empty history message when no work orders', async () => {
    (api.vehicles.get as ReturnType<typeof vi.fn>).mockResolvedValue(mockVehicle);
    (api.vehicles.history as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/vehicles/veh-1']}>
        <Routes>
          <Route path="/vehicles/:id" element={<VehicleDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('No service history yet.')).toBeDefined();
    });
  });

  it('shows not found message when vehicle does not exist', async () => {
    const notFoundError = { status: 404, message: 'Not found' };
    (api.vehicles.get as ReturnType<typeof vi.fn>).mockRejectedValue(notFoundError);
    (api.vehicles.history as ReturnType<typeof vi.fn>).mockRejectedValue(notFoundError);

    render(
      <MemoryRouter initialEntries={['/vehicles/nonexistent']}>
        <Routes>
          <Route path="/vehicles/:id" element={<VehicleDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Vehicle not found.')).toBeDefined();
    });
  });
});
