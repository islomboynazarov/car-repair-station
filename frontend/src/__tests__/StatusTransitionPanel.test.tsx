import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StatusTransitionPanel from '../components/StatusTransitionPanel';
import type { WorkOrder } from '../api/types';

vi.mock('../api/client', () => ({
  api: {
    workOrders: {
      updateStatus: vi.fn(),
    },
  },
}));

import { api } from '../api/client';

function makeWorkOrder(status: WorkOrder['status']): WorkOrder {
  return {
    id: 'wo-test-1',
    vehicleId: 'veh-1',
    advisorId: 'emp-1',
    intakeDate: '2026-01-01T00:00:00.000Z',
    complaint: 'Test',
    status,
    totalAmount: 100,
    paidAmount: 0,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('StatusTransitionPanel', () => {
  describe('Appointment status', () => {
    it('renders WorkOrder and Cancelled buttons', () => {
      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('Appointment')}
          onUpdate={vi.fn()}
        />
      );

      expect(screen.getByRole('button', { name: 'WorkOrder' })).toBeDefined();
      expect(screen.getByRole('button', { name: 'Cancelled' })).toBeDefined();
    });

    it('does not render InProgress, Paid, Closed buttons', () => {
      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('Appointment')}
          onUpdate={vi.fn()}
        />
      );

      expect(screen.queryByRole('button', { name: 'InProgress' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Paid' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Closed' })).toBeNull();
    });
  });

  describe('InProgress status', () => {
    it('renders OnHold and Ready buttons', () => {
      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('InProgress')}
          onUpdate={vi.fn()}
        />
      );

      expect(screen.getByRole('button', { name: 'OnHold' })).toBeDefined();
      expect(screen.getByRole('button', { name: 'Ready' })).toBeDefined();
    });

    it('does not render WorkOrder or Cancelled buttons', () => {
      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('InProgress')}
          onUpdate={vi.fn()}
        />
      );

      expect(screen.queryByRole('button', { name: 'WorkOrder' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Cancelled' })).toBeNull();
    });
  });

  describe('Ready status', () => {
    it('renders only the Paid button', () => {
      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('Ready')}
          onUpdate={vi.fn()}
        />
      );

      expect(screen.getByRole('button', { name: 'Paid' })).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Closed' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Cancelled' })).toBeNull();
    });
  });

  describe('Cancelled transition', () => {
    it('shows cancelReason input after clicking the Cancelled button', async () => {
      const user = userEvent.setup();

      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('Appointment')}
          onUpdate={vi.fn()}
        />
      );

      await user.click(screen.getByRole('button', { name: 'Cancelled' }));

      await waitFor(() => {
        expect(screen.getByLabelText('Cancel reason')).toBeDefined();
      });
    });

    it('does not call updateStatus until reason is entered and confirmed', async () => {
      const user = userEvent.setup();
      const mockUpdate = vi.fn();

      (api.workOrders.updateStatus as ReturnType<typeof vi.fn>).mockResolvedValue(
        makeWorkOrder('Cancelled')
      );

      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('Appointment')}
          onUpdate={mockUpdate}
        />
      );

      await user.click(screen.getByRole('button', { name: 'Cancelled' }));

      // Confirm button should be disabled when reason is empty
      const confirmButton = screen.getByRole('button', { name: 'Confirm' });
      expect((confirmButton as HTMLButtonElement).disabled).toBe(true);

      // Enter a reason
      await user.type(screen.getByLabelText('Cancel reason'), 'Customer no-show');

      // Now confirm button should be enabled
      expect((confirmButton as HTMLButtonElement).disabled).toBe(false);

      await user.click(confirmButton);

      await waitFor(() => {
        expect(api.workOrders.updateStatus).toHaveBeenCalledWith('wo-test-1', {
          status: 'Cancelled',
          cancelReason: 'Customer no-show',
        });
      });
    });
  });

  describe('Terminal states', () => {
    it('shows no transitions for Closed status', () => {
      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('Closed')}
          onUpdate={vi.fn()}
        />
      );

      expect(screen.getByText('No further transitions available (terminal state).')).toBeDefined();
    });

    it('shows no transitions for Cancelled status', () => {
      render(
        <StatusTransitionPanel
          workOrder={makeWorkOrder('Cancelled')}
          onUpdate={vi.fn()}
        />
      );

      expect(screen.getByText('No further transitions available (terminal state).')).toBeDefined();
    });
  });
});
