export interface Customer {
  id: string;
  fullName: string;
  phone: string;
  email?: string;
  deletedAt?: string;
  createdAt: string;
  vehicles?: Vehicle[];
}

export interface Vehicle {
  id: string;
  customerId: string;
  make: string;
  model: string;
  year: number;
  vin: string;
  licensePlate: string;
  mileage: number;
  color: string;
  photoUrl?: string;
  deletedAt?: string;
}

export interface Employee {
  id: string;
  fullName: string;
  role: 'ADMIN' | 'ADVISOR' | 'MECHANIC';
  hourlyRate: number;
  specialization?: string;
}

export type WorkOrderStatus =
  | 'Appointment'
  | 'WorkOrder'
  | 'InProgress'
  | 'OnHold'
  | 'Ready'
  | 'Paid'
  | 'Closed'
  | 'Cancelled';

export interface WorkOrder {
  id: string;
  vehicleId: string;
  advisorId: string;
  mechanicId?: string;
  intakeDate: string;
  complaint: string;
  diagnosticNotes?: string;
  status: WorkOrderStatus;
  totalAmount: number;
  paidAmount: number;
  cancelReason?: string;
  lineItems?: LineItem[];
  payments?: Payment[];
  vehicle?: { make: string; model: string; year: number };
  advisor?: { fullName: string };
  mechanic?: { fullName: string };
}

export type LineItemType = 'SERVICE' | 'PART';

export interface LineItem {
  id: string;
  workOrderId: string;
  type: LineItemType;
  serviceId?: string;
  partId?: string;
  performerId?: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface Payment {
  id: string;
  workOrderId: string;
  amount: number;
  paidAt: string;
  method: string;
}

export interface AuditLog {
  id: string;
  workOrderId: string;
  actorId: string;
  action: string;
  fromValue?: string;
  toValue?: string;
  reason?: string;
  createdAt: string;
}

export interface Service {
  id: string;
  code: string;
  name: string;
  standardHours: number;
  price: number;
}

export interface Part {
  id: string;
  sku: string;
  name: string;
  purchasePrice: number;
  salePrice: number;
}
