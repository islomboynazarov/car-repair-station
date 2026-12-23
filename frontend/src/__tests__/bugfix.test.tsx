/**
 * Regression tests for bugs fixed from context/QA_REPORT.md.
 *
 * BUG-03: Backend error messages not surfaced — ApiError uses body.error
 * BUG-06: Line items table shows raw UUID instead of service/part name
 * BUG-10: Global search results are not clickable / navigable
 * BUG-12: Terminal state StatusTransitionPanel shows current status
 * BUG-13: Work Order 404 shows user-friendly message
 * BUG-14: Default API URL uses port 3001, not 3000
 *
 * Strategy: no vi.mock('../api/client') — the real module is used so that
 * BUG-03 and BUG-14 can verify the actual request() error-parsing logic by
 * stubbing globalThis.fetch. Component tests (BUG-06, BUG-10, BUG-12, BUG-13)
 * use vi.spyOn on the imported api object to intercept API calls without
 * touching the real network layer.
 */

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import LineItemsEditor from '../components/LineItemsEditor';
import StatusTransitionPanel from '../components/StatusTransitionPanel';
import GlobalSearch from '../components/GlobalSearch';
import WorkOrderDetailPage from '../pages/WorkOrderDetailPage';
import type { WorkOrder } from '../api/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeWorkOrder(overrides: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id: 'wo-bug-test',
    vehicleId: 'veh-1',
    advisorId: 'emp-1',
    intakeDate: '2026-01-01T00:00:00.000Z',
    complaint: 'Bug test complaint',
    status: 'InProgress',
    totalAmount: 100,
    paidAmount: 0,
    lineItems: [],
    payments: [],
    ...overrides,
  };
}

/** Component rendered inside MemoryRouter to track the current path. */
function LocationDisplay() {
  const { pathname } = useLocation();
  return <span data-testid="current-path">{pathname}</span>;
}

// ---------------------------------------------------------------------------
// Global cleanup after each test
// ---------------------------------------------------------------------------

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ===========================================================================
// BUG-03: API error messages surfaced from body.error
// ===========================================================================

describe('BUG-03: ApiError message comes from body.error', () => {
  /**
   * These tests call the REAL request() function (not a mock) and stub
   * globalThis.fetch to return controlled HTTP responses. They verify that
   * the fix body?.error ?? body?.message ?? response.statusText is in place.
   */

  it('BUG-03-a: status 409 — ApiError.message equals body.error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok:         false,
      status:     409,
      statusText: 'Conflict',
      json:       () => Promise.resolve({ error: 'some specific error message' }),
    }));

    let caught: unknown;
    try {
      await api.workOrders.list();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    const apiErr = caught as ApiError;
    expect(apiErr.status).toBe(409);
    expect(apiErr.message).toBe('some specific error message');
    // Crucially NOT the HTTP status text "Conflict"
    expect(apiErr.message).not.toBe('Conflict');
  });

  it('BUG-03-b: status 400 — ApiError.message falls back to body.message when no body.error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok:         false,
      status:     400,
      statusText: 'Bad Request',
      json:       () => Promise.resolve({ message: 'fallback message from body.message' }),
    }));

    let caught: unknown;
    try {
      await api.workOrders.list();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    const apiErr = caught as ApiError;
    expect(apiErr.status).toBe(400);
    expect(apiErr.message).toBe('fallback message from body.message');
  });

  it('BUG-03-c: status 500 — ApiError.message falls back to statusText when no JSON body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok:         false,
      status:     500,
      statusText: 'Internal Server Error',
      json:       () => Promise.reject(new SyntaxError('Unexpected token')),
    }));

    let caught: unknown;
    try {
      await api.workOrders.list();
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    const apiErr = caught as ApiError;
    expect(apiErr.status).toBe(500);
    expect(apiErr.message).toBe('Internal Server Error');
  });
});

// ===========================================================================
// BUG-06: Line items table shows service/part name, not raw UUID
// ===========================================================================

describe('BUG-06: LineItemsEditor description shows service/part name', () => {
  const mockServices = [
    { id: 'svc-123', code: 'SVC001', name: 'Oil Change', standardHours: 1, price: 59.99 },
  ];
  const mockParts = [
    { id: 'part-456', sku: 'PART001', name: 'Oil Filter', purchasePrice: 10, salePrice: 12.99 },
  ];

  beforeEach(() => {
    vi.spyOn(api.services, 'list').mockResolvedValue(mockServices);
    vi.spyOn(api.parts, 'list').mockResolvedValue(mockParts);
  });

  it('BUG-06-a: line item with serviceId shows service name in Description cell', async () => {
    const wo = makeWorkOrder({
      lineItems: [
        {
          id:          'li-svc',
          workOrderId: 'wo-bug-test',
          type:        'SERVICE',
          serviceId:   'svc-123',
          quantity:    1,
          unitPrice:   59.99,
          subtotal:    59.99,
        },
      ],
    });

    render(<LineItemsEditor workOrder={wo} onUpdate={vi.fn()} />);

    // Wait for catalog to load and name to replace the UUID
    await waitFor(() => {
      expect(screen.queryByText('Loading catalog...')).toBeNull();
    });

    // "Oil Change" appears in the description cell AND the service select dropdown —
    // use getAllByText and verify at least one match exists
    expect(screen.getAllByText('Oil Change').length).toBeGreaterThan(0);
    // Raw UUID must NOT appear anywhere in the rendered output
    expect(screen.queryByText('svc-123')).toBeNull();
  });

  it('BUG-06-b: line item with partId shows part name in Description cell', async () => {
    const wo = makeWorkOrder({
      lineItems: [
        {
          id:          'li-part',
          workOrderId: 'wo-bug-test',
          type:        'PART',
          partId:      'part-456',
          quantity:    2,
          unitPrice:   12.99,
          subtotal:    25.98,
        },
      ],
    });

    render(<LineItemsEditor workOrder={wo} onUpdate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.queryByText('Loading catalog...')).toBeNull();
    });

    // "Oil Filter" appears in the description cell AND the part select dropdown
    expect(screen.getAllByText('Oil Filter').length).toBeGreaterThan(0);
    // Raw UUID must NOT appear anywhere
    expect(screen.queryByText('part-456')).toBeNull();
  });

  it('BUG-06-c: line item with unknown serviceId shows UUID as fallback', async () => {
    const wo = makeWorkOrder({
      lineItems: [
        {
          id:          'li-unknown',
          workOrderId: 'wo-bug-test',
          type:        'SERVICE',
          serviceId:   'unknown-uuid-not-in-catalog',
          quantity:    1,
          unitPrice:   50,
          subtotal:    50,
        },
      ],
    });

    render(<LineItemsEditor workOrder={wo} onUpdate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.queryByText('Loading catalog...')).toBeNull();
    });

    // UUID appears as fallback when no matching service is found
    expect(screen.getByText('unknown-uuid-not-in-catalog')).toBeDefined();
  });
});

// ===========================================================================
// BUG-10: Global search results navigate on click
// ===========================================================================

describe('BUG-10: GlobalSearch result items navigate on click', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('BUG-10-a: clicking a customer result navigates to /customers/:id', async () => {
    vi.spyOn(api, 'search').mockResolvedValue({
      customers: [
        {
          id:        'cust-nav-1',
          fullName:  'Jane Doe',
          phone:     '+1-555-NAV-0001',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      vehicles: [],
    });

    const user = userEvent.setup({
      advanceTimers: (ms) => vi.advanceTimersByTime(ms),
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <LocationDisplay />
        <GlobalSearch />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('current-path').textContent).toBe('/');

    const input = screen.getByRole('textbox');
    await user.type(input, 'Jane');

    await act(async () => {
      vi.advanceTimersByTime(300);
      // Flush Promise microtasks so the api.search resolved value is applied
      await Promise.resolve();
      await Promise.resolve();
    });

    // Wait for the customer result to appear in the dropdown
    await waitFor(() => {
      expect(screen.getByText(/Jane Doe/)).toBeDefined();
    });

    await user.click(screen.getByText(/Jane Doe/));

    // After click the navigation should have fired
    expect(screen.getByTestId('current-path').textContent).toBe('/customers/cust-nav-1');
  });

  it('BUG-10-b: clicking a vehicle result navigates to /vehicles/:id', async () => {
    vi.spyOn(api, 'search').mockResolvedValue({
      customers: [],
      vehicles: [
        {
          id:           'veh-nav-1',
          customerId:   'cust-nav-1',
          make:         'Honda',
          model:        'Accord',
          year:         2022,
          vin:          'NAV-TEST-VIN',
          licensePlate: 'NAV-123',
          mileage:      10000,
          color:        'Blue',
        },
      ],
    });

    const user = userEvent.setup({
      advanceTimers: (ms) => vi.advanceTimersByTime(ms),
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <LocationDisplay />
        <GlobalSearch />
      </MemoryRouter>,
    );

    const input = screen.getByRole('textbox');
    await user.type(input, 'Honda');

    await act(async () => {
      vi.advanceTimersByTime(300);
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByText(/Honda Accord/)).toBeDefined();
    });

    await user.click(screen.getByText(/Honda Accord/));

    expect(screen.getByTestId('current-path').textContent).toBe('/vehicles/veh-nav-1');
  });
});

// ===========================================================================
// BUG-12: Terminal state StatusTransitionPanel shows current status
// ===========================================================================

describe('BUG-12: StatusTransitionPanel shows current status in terminal state', () => {
  it('BUG-12-a: Closed work order — panel renders text containing "Closed"', () => {
    render(
      <StatusTransitionPanel
        workOrder={makeWorkOrder({ status: 'Closed' })}
        onUpdate={vi.fn()}
      />,
    );

    // The panel must show "Current status: Closed"
    const statusEl = screen.getByText(/Current status:/);
    expect(statusEl.textContent).toContain('Closed');
  });

  it('BUG-12-b: Cancelled work order — panel renders text containing "Cancelled"', () => {
    render(
      <StatusTransitionPanel
        workOrder={makeWorkOrder({ status: 'Cancelled' })}
        onUpdate={vi.fn()}
      />,
    );

    const statusEl = screen.getByText(/Current status:/);
    expect(statusEl.textContent).toContain('Cancelled');
  });
});

// ===========================================================================
// BUG-13: Work Order 404 shows user-friendly message
// ===========================================================================

describe('BUG-13: WorkOrderDetailPage 404 shows friendly message', () => {
  it('BUG-13-a: "Work order not found." shown when API returns 404 ApiError', async () => {
    vi.spyOn(api.workOrders, 'get').mockRejectedValue(
      new ApiError(404, 'Not Found'),
    );

    render(
      <MemoryRouter initialEntries={['/work-orders/nonexistent-id']}>
        <Routes>
          <Route path="/work-orders/:id" element={<WorkOrderDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Initially shows loading spinner
    expect(screen.getByText(/Loading work order/i)).toBeDefined();

    // After the rejected promise resolves, the friendly 404 message appears
    await waitFor(() => {
      expect(screen.getByText(/Work order not found/i)).toBeDefined();
    });

    // Raw HTTP status text must NOT be shown
    expect(screen.queryByText(/Not Found/)).toBeNull();
  });
});

// ===========================================================================
// BUG-14: Default API URL uses port 3001
// ===========================================================================

describe('BUG-14: Default API base URL uses port 3001', () => {
  it('BUG-14-a: requests go to localhost:3001 when VITE_API_URL is not overriding port 3000', async () => {
    // The fix changed the hardcoded fallback from 3000 to 3001.
    // We verify this by stubbing fetch and asserting the URL passed to it.
    const mockFetch = vi.fn().mockResolvedValue({
      ok:   true,
      json: () => Promise.resolve([]),
    });
    vi.stubGlobal('fetch', mockFetch);

    await api.workOrders.list();

    expect(mockFetch).toHaveBeenCalledOnce();
    const calledUrl: string = mockFetch.mock.calls[0][0];
    expect(calledUrl).toContain('localhost:3001');
    // Must NOT use the old wrong port
    expect(calledUrl).not.toContain('localhost:3000');
  });
});
