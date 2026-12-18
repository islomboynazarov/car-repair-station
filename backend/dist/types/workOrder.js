"use strict";
/**
 * WorkOrder domain types.
 *
 * Values are plain string literals matching the Prisma enum names exactly so
 * they can be used interchangeably with Prisma-typed values without importing
 * @prisma/client.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmployeeRole = exports.WorkOrderStatus = void 0;
exports.WorkOrderStatus = {
    Appointment: 'Appointment',
    WorkOrder: 'WorkOrder',
    InProgress: 'InProgress',
    OnHold: 'OnHold',
    Ready: 'Ready',
    Paid: 'Paid',
    Closed: 'Closed',
    Cancelled: 'Cancelled',
};
exports.EmployeeRole = {
    ADMIN: 'ADMIN',
    ADVISOR: 'ADVISOR',
    MECHANIC: 'MECHANIC',
};
