# TASK: Car Repair Station Management System

## 1. Application Overview
A web application for managing the daily operations of a single car service station. It replaces paper logs and spreadsheets with a centralized system tracking customers, vehicles, service bookings, work orders, spare parts consumption, payments, and full vehicle service history.

### User Roles
- **Administrator / Service Advisor:** Manages customers and vehicles, creates appointments and work orders, assigns mechanics, adds services/parts, records payments, issues invoices, and performs authorized state rollbacks.
- **Mechanic:** Views assigned work orders, logs diagnostic notes, records completed jobs and spare parts used, and updates job progress.
- **Customer:** Vehicle owner linked to vehicles and work orders (view-only access to their own vehicles and visit history).

### Core Domain Entities
- **Customer:** `id`, `fullName`, `phone` (indexed), `email`, `deletedAt` (soft-delete), `createdAt`. Relation: 1 Customer -> N Vehicles.
- **Vehicle:** `id`, `customerId`, `make`, `model`, `year`, `vin` (unique, indexed), `licensePlate` (indexed), `mileage`, `color`, `photoUrl` (optional string), `deletedAt` (soft-delete).
- **Employee:** `id`, `fullName`, `role` (`ADMIN`, `ADVISOR`, `MECHANIC`), `hourlyRate`, `specialization`.
- **Service (Price List):** `id`, `code` (unique), `name`, `standardHours`, `price`.
- **Part (Inventory/Catalog):** `id`, `sku` (unique), `name`, `purchasePrice`, `salePrice`.
- **WorkOrder (Visit):** `id`, `vehicleId`, `advisorId`, `mechanicId` (nullable), `intakeDate`, `complaint`, `diagnosticNotes`, `status`, `totalAmount`, `paidAmount`, `cancelReason` (nullable).
- **LineItem:** `id`, `workOrderId`, `type` (`SERVICE` | `PART`), `serviceId` (nullable), `partId` (nullable), `performerId` (nullable), `quantity`, `unitPrice`, `subtotal`.
- **Payment:** `id`, `workOrderId`, `amount`, `paidAt`, `method`.
- **AuditLog:** `id`, `workOrderId`, `actorId`, `action` (e.g., `STATUS_CHANGE`, `AMOUNT_CHANGE`, `ROLLBACK`), `fromValue`, `toValue`, `reason`, `createdAt`.

---

## 2. Main User Flows
1. **Customer & Vehicle Intake:** Service Advisor searches by phone, name, VIN, or license plate. If new, registers the Customer and Vehicle.
2. **Booking & Work Order Creation:** Advisor creates an `Appointment`, converts it to an open `WorkOrder` with the customer's complaint, and assigns a Mechanic.
3. **Diagnosis & Execution:** Mechanic moves the order to `InProgress`, records diagnostic notes, and adds `LineItem` entries (services from the price list and consumed spare parts). If waiting on parts or customer approval, transitions to `OnHold`.
4. **Completion & Billing:** Once work finishes, order moves to `Ready`. System calculates `totalAmount` from all line items. Advisor records `Payment` entries until balance reaches zero, moves status to `Paid`, and finally to `Closed`.
5. **Vehicle History Lookup:** Advisor or Customer views a Vehicle card displaying full chronological visit history, completed jobs, mileage progression, and audit trail.

---

## 3. Business Rules

### 3.1 Visit Lifecycle (Centralized State Machine)
All status changes **must** pass through a single dedicated `WorkOrderStateMachine` service. Scattering `if (status === ...)` transition logic across controllers or routes is strictly forbidden.

**States:**
- Main chain: `Appointment` -> `WorkOrder` -> `InProgress` -> `Ready` -> `Paid` -> `Closed`
- Side states:
  - `Cancelled`: reachable from `Appointment` or `WorkOrder` (any stage strictly *before* `InProgress`). Requires a non-empty `cancelReason`.
  - `OnHold`: reachable from `InProgress` (waiting for parts or customer approval) and can resume back to `InProgress`.

**Transition Guards:**
- **Forward-only main chain:** Standard transitions only move forward one step along the main chain (plus the allowed `Cancelled` and `OnHold` edges).
- **Zero-balance guard for `Paid`:** Transitioning to `Paid` is blocked unless `totalAmount - paidAmount === 0`.
- **Terminal states:** `Closed` and `Cancelled` are terminal for standard users; no forward transitions exist from them.
- **Admin-only rollbacks:** Moving backward to an earlier state is permitted **only** for users with the `ADMIN` role and **must** require a `reason` and write an `AuditLog` record.

### 3.2 Calculations, Auditing & Data Integrity
- **Order Total Calculation:** `WorkOrder.totalAmount` must automatically equal the sum of all `LineItem.subtotal` (`quantity * unitPrice`) whenever line items are added, updated, or removed.
- **Audit Logging:** Every status transition (forward, cancel, hold, or rollback) and every change to `totalAmount` or `paidAmount` must automatically create an `AuditLog` entry recording who made the change, old/new values, timestamp, and reason (when applicable).
- **Soft-Delete:** Deleting a `Customer` or `Vehicle` sets `deletedAt` instead of removing database rows. Soft-deleted records are hidden from active search/lists by default, while historical `WorkOrder` records remain intact and viewable.
- **Role-Based Access Control (RBAC):** All API routes enforce authentication and role checks (`ADMIN`, `ADVISOR`, `MECHANIC`, `CUSTOMER`). Mechanics can only modify work orders assigned to them and cannot perform rollbacks or record payments.

---

## 4. Technology Constraints
- **Repository Layout:** Monorepo with `/backend` and `/frontend` directories.
- **Backend:** Node.js, Express, TypeScript (`backend/src/`), RESTful JSON API with request validation.
- **Database & ORM:** SQLite (`dev.db`) managed via Prisma (`backend/prisma/schema.prisma`) with explicit database indexes on `Vehicle.vin`, `Vehicle.licensePlate`, and `Customer.phone`.
- **Frontend:** React, Vite, TypeScript (`frontend/src/`).
- **Testing:** Automated unit and integration tests (e.g., Vitest or Jest + Supertest) covering state machine transitions, guards, total calculation, and RBAC.

---

## 5. Acceptance Criteria
1. **Relational Schema & Indexes:** Prisma schema defines all core entities, foreign keys, soft-delete fields (`deletedAt`), and indexes on `VIN`, `licensePlate`, and `phone`.
2. **State Machine Isolation & Guards:** `WorkOrderStateMachine` is implemented in a single module with 100% unit test coverage of valid edges, invalid skips, unpaid `Paid` rejection, pre-`InProgress` `Cancelled` rule, and `ADMIN`-only rollback with audit logging.
3. **CRUD & Search API:** REST endpoints support creating/reading/updating/soft-deleting customers and vehicles, managing price-list services/parts, managing work orders and line items, recording payments, and searching by customer name, phone, license plate, or VIN.
4. **RBAC & Auth:** JWT or session authentication protects endpoints and enforces role permissions for Admin, Service Advisor, Mechanic, and Customer.
5. **Frontend Views:** UI provides:
   - Customer list and detail card (with linked vehicles and visit timeline).
   - Vehicle detail card (with full job history and mileage).
   - Filterable Work Orders table (by status, date, mechanic, vehicle).
   - Interactive Work Order form (adding catalog services/parts with live total calculation and state transition controls).
   - Global search bar (full name, phone, license plate, VIN).

---

## 6. Out-of-Scope Features (v1)
- Binary file uploads / cloud object storage for vehicle or diagnostic photos (use plain `photoUrl` string fields only).
- Real-time SMS, email, or push notifications to customers.
- Multi-branch / multi-warehouse inventory tracking or automated supplier purchase orders.
- Payment gateway integrations (Stripe/PayPal)—payments are recorded manually by Advisors.
- PDF invoice rendering/printing (structured invoice data via API/UI view is sufficient).
