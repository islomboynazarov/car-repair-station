import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import WorkOrdersPage from '../pages/WorkOrdersPage';

vi.mock('../api/client', () => ({
  api: {
    workOrders: {
      list: vi.fn(),
    },
  },
}));

import { api } from '../api/client';

const mockWorkOrders = [
  {
    id: 'wo-aaa11100',
    vehicleId: 'veh-bbb22200',
    advisorId: 'emp-ccc33300',
    intakeDate: '2026-06-01T00:00:00.000Z',
    complaint: 'Oil change',
    status: 'InProgress',
    totalAmount: 150,
    paidAmount: 0,
  },
  {
    id: 'wo-ddd44400',
    vehicleId: 'veh-eee55500',
    advisorId: 'emp-fff66600',
    intakeDate: '2026-07-01T00:00:00.000Z',
    complaint: 'Brake inspection',
    status: 'Ready',
    totalAmount: 300,
    paidAmount: 0,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('WorkOrdersPage', () => {
  it('renders a table showing all work orders from mocked API', async () => {
    (api.workOrders.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockWorkOrders);

    render(
      <MemoryRouter>
        <WorkOrdersPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('$150.00')).toBeDefined();
      expect(screen.getByText('$300.00')).toBeDefined();
    });
  });

  it('calls api.workOrders.list with status filter when status changes', async () => {
    const user = userEvent.setup();
    (api.workOrders.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockWorkOrders);

    render(
      <MemoryRouter>
        <WorkOrdersPage />
      </MemoryRouter>
    );

    // Wait for initial render
    await waitFor(() => {
      expect(api.workOrders.list).toHaveBeenCalledWith({});
    });

    // Change the status filter
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'InProgress');

    await waitFor(() => {
      expect(api.workOrders.list).toHaveBeenCalledWith({ status: 'InProgress' });
    });
  });

  it('shows loading state initially', () => {
    (api.workOrders.list as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));

    render(
      <MemoryRouter>
        <WorkOrdersPage />
      </MemoryRouter>
    );

    expect(screen.getByText('Loading work orders...')).toBeDefined();
  });

  it('shows error state when API fails', async () => {
    (api.workOrders.list as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('API error'));

    render(
      <MemoryRouter>
        <WorkOrdersPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/API error/)).toBeDefined();
    });
  });

  it('shows empty state when no work orders match', async () => {
    (api.workOrders.list as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    render(
      <MemoryRouter>
        <WorkOrdersPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('No work orders found.')).toBeDefined();
    });
  });
});
