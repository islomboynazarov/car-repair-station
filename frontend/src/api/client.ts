import type { AuditLog, Customer, LineItem, Part, Payment, Service, Vehicle, WorkOrder } from './types';

const BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

function buildQuery(filters?: Record<string, string | undefined>): string {
  if (!filters) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') {
      params.set(key, value);
    }
  }
  const str = params.toString();
  return str ? `?${str}` : '';
}

function getToken(): string | null {
  return localStorage.getItem('auth_token');
}

export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string; message?: string };
    const message = body?.error ?? body?.message ?? response.statusText;
    if (response.status === 401) {
      window.location.href = '/login';
    }
    throw new ApiError(response.status, message);
  }

  return response.json() as Promise<T>;
}

export const api = {
  auth: {
    login: (fullName: string, password: string) =>
      request<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ fullName, password }),
      }),
  },
  search: (q: string) =>
    request<{ customers: Customer[]; vehicles: Vehicle[] }>(
      `/api/search?q=${encodeURIComponent(q)}`
    ),
  customers: {
    list: () => request<Customer[]>('/api/customers'),
    get: (id: string) => request<Customer>(`/api/customers/${id}`),
    search: (q: string) => request<Customer[]>(`/api/customers/search?q=${encodeURIComponent(q)}`),
  },
  vehicles: {
    get: (id: string) => request<Vehicle>(`/api/vehicles/${id}`),
    history: (id: string) => request<WorkOrder[]>(`/api/vehicles/${id}/history`),
  },
  workOrders: {
    list: (filters?: { status?: string; mechanicId?: string; vehicleId?: string; from?: string; to?: string }) =>
      request<WorkOrder[]>(`/api/work-orders${buildQuery(filters)}`),
    get: (id: string) => request<WorkOrder>(`/api/work-orders/${id}`),
    create: (data: Partial<WorkOrder>) =>
      request<WorkOrder>('/api/work-orders', { method: 'POST', body: JSON.stringify(data) }),
    updateStatus: (id: string, body: { status: string; cancelReason?: string; reason?: string }) =>
      request<WorkOrder>(`/api/work-orders/${id}/status`, { method: 'PATCH', body: JSON.stringify(body) }),
    auditLog: (id: string) => request<AuditLog[]>(`/api/work-orders/${id}/audit-log`),
    addLineItem: (id: string, data: Partial<LineItem>) =>
      request<WorkOrder>(`/api/work-orders/${id}/line-items`, { method: 'POST', body: JSON.stringify(data) }),
    updateLineItem: (id: string, liId: string, data: Partial<LineItem>) =>
      request<WorkOrder>(`/api/work-orders/${id}/line-items/${liId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    removeLineItem: (id: string, liId: string) =>
      request<WorkOrder>(`/api/work-orders/${id}/line-items/${liId}`, { method: 'DELETE' }),
    payments: (id: string) => request<Payment[]>(`/api/work-orders/${id}/payments`),
    recordPayment: (id: string, data: { amount: number; method: string }) =>
      request<Payment>(`/api/work-orders/${id}/payments`, { method: 'POST', body: JSON.stringify(data) }),
  },
  services: {
    list: () => request<Service[]>('/api/services'),
  },
  parts: {
    list: () => request<Part[]>('/api/parts'),
  },
};
