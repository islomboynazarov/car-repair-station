/**
 * WorkOrder domain types.
 *
 * Values are plain string literals matching the Prisma enum names exactly so
 * they can be used interchangeably with Prisma-typed values without importing
 * @prisma/client.
 */

export const WorkOrderStatus = {
  Appointment: 'Appointment',
  WorkOrder: 'WorkOrder',
  InProgress: 'InProgress',
  OnHold: 'OnHold',
  Ready: 'Ready',
  Paid: 'Paid',
  Closed: 'Closed',
  Cancelled: 'Cancelled',
} as const;

export type WorkOrderStatus = (typeof WorkOrderStatus)[keyof typeof WorkOrderStatus];

export const EmployeeRole = {
  ADMIN: 'ADMIN',
  ADVISOR: 'ADVISOR',
  MECHANIC: 'MECHANIC',
} as const;

export type EmployeeRole = (typeof EmployeeRole)[keyof typeof EmployeeRole];

export interface TransitionOptions {
  cancelReason?: string;
  totalAmount?: number;
  paidAmount?: number;
}
