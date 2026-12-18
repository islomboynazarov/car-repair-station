import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import LineItemsEditor from '../components/LineItemsEditor';
import type { WorkOrder, Service, Part } from '../api/types';

vi.mock('../api/client', () => ({
  api: {
    workOrders: {
      addLineItem: vi.fn(),
      removeLineItem: vi.fn(),
    },
    services: {
      list: vi.fn(),
    },
    parts: {
      list: vi.fn(),
    },
  },
}));

import { api } from '../api/client';

const mockServices: Service[] = [
  { id: 'svc-1', code: 'SVC001', name: 'Oil Change', standardHours: 1, price: 75 },
];

const mockParts: Part[] = [
  { id: 'part-1', sku: 'P001', name: 'Oil Filter', purchasePrice: 10, salePrice: 20 },
];

const baseWorkOrder: WorkOrder = {
  id: 'wo-1',
  vehicleId: 'veh-1',
  advisorId: 'emp-1',
  intakeDate: '2026-01-01T00:00:00.000Z',
  complaint: 'Test complaint',
  status: 'InProgress',
  totalAmount: 100,
  paidAmount: 0,
  lineItems: [
    {
      id: 'li-1',
      workOrderId: 'wo-1',
      type: 'SERVICE',
      quantity: 2,
      unitPrice: 50,
      subtotal: 100,
    },
  ],
};

// Wrapper manages workOrder state so onUpdate re-renders with new props
function Wrapper({ initialWO }: { initialWO: WorkOrder }) {
  const [wo, setWo] = useState<WorkOrder>(initialWO);
  return <LineItemsEditor workOrder={wo} onUpdate={setWo} />;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('LineItemsEditor', () => {
  it('shows the initial total calculated from existing line items', async () => {
    (api.services.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockServices);
    (api.parts.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockParts);

    render(<Wrapper initialWO={baseWorkOrder} />);

    // Initial total = 2 * 50 = $100.00
    expect(screen.getByTestId('line-items-total').textContent).toBe('$100.00');
  });

  it('updates the displayed total when a service line item is added', async () => {
    const user = userEvent.setup();

    (api.services.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockServices);
    (api.parts.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockParts);

    const updatedWorkOrder: WorkOrder = {
      ...baseWorkOrder,
      totalAmount: 175,
      lineItems: [
        ...baseWorkOrder.lineItems!,
        {
          id: 'li-2',
          workOrderId: 'wo-1',
          type: 'SERVICE',
          quantity: 1,
          unitPrice: 75,
          subtotal: 75,
        },
      ],
    };
    (api.workOrders.addLineItem as ReturnType<typeof vi.fn>).mockResolvedValue(updatedWorkOrder);

    render(<Wrapper initialWO={baseWorkOrder} />);

    // Initial total
    expect(screen.getByTestId('line-items-total').textContent).toBe('$100.00');

    // Wait for catalog to load (services and parts)
    await waitFor(() => {
      expect(screen.queryByText('Loading catalog...')).toBeNull();
    });

    // Click the first "Add" button (service add form)
    const addButtons = screen.getAllByRole('button', { name: 'Add' });
    await user.click(addButtons[0]);

    // Total should update after line item added
    await waitFor(() => {
      expect(screen.getByTestId('line-items-total').textContent).toBe('$175.00');
    });
  });

  it('shows no line items message when work order has empty lineItems', async () => {
    (api.services.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockServices);
    (api.parts.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockParts);

    const emptyWO: WorkOrder = { ...baseWorkOrder, lineItems: [], totalAmount: 0 };

    render(<Wrapper initialWO={emptyWO} />);

    expect(screen.getByText('No line items yet.')).toBeDefined();
    expect(screen.getByTestId('line-items-total').textContent).toBe('$0.00');
  });

  it('calls removeLineItem when Remove button is clicked', async () => {
    const user = userEvent.setup();

    (api.services.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockServices);
    (api.parts.list as ReturnType<typeof vi.fn>).mockResolvedValue(mockParts);

    const afterRemoveWO: WorkOrder = { ...baseWorkOrder, lineItems: [], totalAmount: 0 };
    (api.workOrders.removeLineItem as ReturnType<typeof vi.fn>).mockResolvedValue(afterRemoveWO);

    render(<Wrapper initialWO={baseWorkOrder} />);

    const removeButton = await screen.findByRole('button', { name: 'Remove' });
    await user.click(removeButton);

    await waitFor(() => {
      expect(api.workOrders.removeLineItem).toHaveBeenCalledWith('wo-1', 'li-1');
    });

    // Total updated to 0 after removal
    await waitFor(() => {
      expect(screen.getByTestId('line-items-total').textContent).toBe('$0.00');
    });
  });
});
