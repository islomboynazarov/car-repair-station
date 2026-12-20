# Car Repair Station — Implementation Plan

## Architecture & Assumptions Summary

### Stack
- **Backend:** Node.js + Express + TypeScript, Prisma ORM with SQLite (`backend/prisma/dev.db`).
- **Frontend:** React 19 + Vite + TypeScript, React Router v7, API client modules under `frontend/src/api/`.
- **Testing:** Vitest + Supertest on the backend; Vitest + Testing Library on the frontend.

### Current Skeleton State
- `backend/src/index.ts`: bare Express stub with `/api/health` only. No Prisma schema yet (the `prisma/` directory has only `dev.db` and `test.db`).
- `frontend/src/App.tsx` / `main.tsx`: placeholder UI with `BrowserRouter` already wired.
- `@prisma/client` is **not** yet in `backend/package.json`; it must be added in INC-01.
- No authentication libraries are installed yet.

### Key Architectural Decisions
1. **Auth:** JWT-based with `jsonwebtoken`. A single `/api/auth/login` endpoint returns a signed token. All other routes require `Authorization: Bearer <token>`. The token payload carries `{ sub, role }`.
2. **Validation:** `zod` on all request bodies/params. Errors return `{ error, details }` with HTTP 400.
3. **State Machine:** `WorkOrderStateMachine` lives in `backend/src/services/WorkOrderStateMachine.ts` as the sole authority for status transitions. No transition logic elsewhere.
4. **Audit Log:** Every status change and every mutation to `totalAmount`/`paidAmount` calls `AuditLogService.record(...)` inside the same DB transaction as the mutation.
5. **Soft Delete:** `Customer` and `Vehicle` use `deletedAt: DateTime?`. All list/search queries append `WHERE deletedAt IS NULL`.
6. **RBAC Middleware:** `requireRole(...roles)` middleware factory placed in `backend/src/middleware/auth.ts`. Mechanic routes include an additional ownership guard.
7. **Frontend API client:** Typed `fetch` wrappers in `frontend/src/api/` (one file per domain). Components never call `fetch` directly.

### Discovered Deviations (confirmed through INC-03a, 2026-12-20)

These patterns emerged during implementation and **must be followed by all remaining increments**:

1. **Prisma 7 LibSQL Adapter:** Every `PrismaClient` instantiation — both in `backend/src/prisma.ts` and in test files — must use the `PrismaLibSql` adapter from `@prisma/adapter-libsql`. Do NOT pass `datasourceUrl` to the constructor; that option was removed in Prisma 7. The standard pattern is:
   ```ts
   import { PrismaLibSql } from '@prisma/adapter-libsql';
   const adapter = new PrismaLibSql({ url: process.env.DATABASE_URL ?? 'file:./prisma/test.db' });
   const prisma = new PrismaClient({ adapter });
   ```

2. **Standard Test File Pattern:** Every backend `*.test.ts` must follow this structure:
   - Define a local `createTestPrisma()` helper using the LibSQL adapter pattern above.
   - `beforeAll`: run `execSync('npx prisma migrate deploy', { cwd: path.resolve(__dirname, '..'), env: { ...process.env }, stdio: 'pipe' })` and `upsert` test employees (never `create`, to survive repeated runs).
   - `afterAll`: guard all collected ID arrays with `.filter((id): id is string => typeof id === 'string')` before any bulk DB calls.
   - For soft-deleted `Vehicle` rows: rename `vin` to a collision-free value (e.g. `` `CLEANED-${id}` ``) in `afterAll` so the original VIN is available on the next run.
   - `vitest.config.ts` already sets `DATABASE_URL=file:./prisma/test.db` and `JWT_SECRET=test-secret-key-for-testing`; test files must NOT hard-code these.
   - `pool: 'forks', singleFork: true` is already set in `vitest.config.ts`; do NOT change it.

3. **`@types/express` v5 Params:** Route handlers must cast params explicitly: `req.params['id'] as string` (not `req.params.id`). The v5 `ParamsDictionary` type is `{ [key: string]: string | string[] }`.

4. **Employee.email field:** The `Employee` model has an `email String @unique` field (added in INC-02 migration). Any test that creates employees must supply `email`.

5. **CUSTOMER Role Gap:** The `EmployeeRole` enum contains only `ADMIN`, `ADVISOR`, `MECHANIC`. The `Customer` entity has no `passwordHash` field. Customer-facing authentication (login, JWT issuance for customers) is not yet designed. Any increment referencing CUSTOMER access control must handle this explicitly — see INC-09 notes.

### File/Folder Conventions
```
backend/
  prisma/schema.prisma
  src/
    index.ts              (Express app entry)
    middleware/
      auth.ts             (JWT verify + requireRole)
    services/
      WorkOrderStateMachine.ts
      AuditLogService.ts
      TotalCalculator.ts
    routes/
      auth.ts
      customers.ts
      vehicles.ts
      employees.ts
      services.ts         (price-list)
      parts.ts
      workOrders.ts
      lineItems.ts
      payments.ts
      auditLog.ts
    prisma.ts             (singleton PrismaClient)
  tests/
    stateMachine.test.ts
    customers.test.ts
    vehicles.test.ts
    workOrders.test.ts
    payments.test.ts
    rbac.test.ts

frontend/src/
  api/
    client.ts             (base fetch helper with auth header)
    customers.ts
    vehicles.ts
    workOrders.ts
    catalog.ts
  components/
    Layout.tsx
    SearchBar.tsx
    StatusBadge.tsx
    ...
  pages/
    LoginPage.tsx
    CustomersPage.tsx
    CustomerDetailPage.tsx
    VehicleDetailPage.tsx
    WorkOrdersPage.tsx
    WorkOrderDetailPage.tsx
  contexts/
    AuthContext.tsx
  App.tsx
```

---

## Ordered Increments

---

### INC-01 — Prisma Schema & Database Setup

**Status:** completed

**Goal:** Define the full relational schema (all entities, foreign keys, indexes, soft-delete fields), install `@prisma/client`, and run the initial migration so subsequent increments have a working database.

**Dependencies:** None.

**Scope / Key Files:**
- `backend/prisma/schema.prisma` — create with all models: `Customer`, `Vehicle`, `Employee`, `Service`, `Part`, `WorkOrder`, `LineItem`, `Payment`, `AuditLog`.
- `backend/src/prisma.ts` — singleton `PrismaClient` export.
- `backend/package.json` — add `@prisma/client` to `dependencies`.
- Run `npx prisma migrate dev --name init` inside `backend/`.
- Run `npx prisma generate` inside `backend/`.

**Schema Notes:**
- `Customer`: `id`, `fullName`, `phone` (@@index), `email`, `deletedAt`, `createdAt`.
- `Vehicle`: `id`, `customerId`, `make`, `model`, `year`, `vin` (@@unique, @@index), `licensePlate` (@@index), `mileage`, `color`, `photoUrl?`, `deletedAt`.
- `Employee`: `id`, `fullName`, `role` (enum: `ADMIN`, `ADVISOR`, `MECHANIC`), `hourlyRate`, `specialization`, `passwordHash` (for auth).
- `Service`: `id`, `code` (@@unique), `name`, `standardHours`, `price`.
- `Part`: `id`, `sku` (@@unique), `name`, `purchasePrice`, `salePrice`.
- `WorkOrder`: `id`, `vehicleId`, `advisorId`, `mechanicId?`, `intakeDate`, `complaint`, `diagnosticNotes?`, `status` (enum), `totalAmount` (default 0), `paidAmount` (default 0), `cancelReason?`.
- `LineItem`: `id`, `workOrderId`, `type` (enum: `SERVICE`, `PART`), `serviceId?`, `partId?`, `performerId?`, `quantity`, `unitPrice`, `subtotal`.
- `Payment`: `id`, `workOrderId`, `amount`, `paidAt`, `method`.
- `AuditLog`: `id`, `workOrderId`, `actorId`, `action`, `fromValue?`, `toValue?`, `reason?`, `createdAt`.
- `WorkOrderStatus` enum: `APPOINTMENT`, `WORK_ORDER`, `IN_PROGRESS`, `ON_HOLD`, `READY`, `PAID`, `CLOSED`, `CANCELLED`.

**Completion Criteria:**
1. `npx --prefix backend prisma validate` exits 0.
2. `npm --prefix backend run build` exits 0.
3. `backend/prisma/migrations/` directory exists with the init migration SQL.
4. `backend/node_modules/@prisma/client` is present.

---

### INC-02 — Auth Middleware & Employee Seed

**Status:** completed

**Goal:** Add JWT-based authentication, a `/api/auth/login` endpoint that accepts employee credentials, and a seed script that creates one employee per role for local development and testing.

**Dependencies:** INC-01.

**Scope / Key Files:**
- `backend/package.json` — add `jsonwebtoken`, `bcryptjs`, `@types/jsonwebtoken`, `@types/bcryptjs`.
- `backend/src/middleware/auth.ts` — `verifyToken` middleware and `requireRole(...roles)` factory.
- `backend/src/routes/auth.ts` — `POST /api/auth/login`.
- `backend/prisma/seed.ts` — seed 3 employees (one ADMIN, one ADVISOR, one MECHANIC) with known password hashes.
- `backend/package.json` `prisma.seed` script entry.
- `backend/src/index.ts` — mount `authRouter` at `/api/auth`.
- `backend/tests/auth.test.ts` — unit tests.

**Completion Criteria:**
1. `POST /api/auth/login` with valid credentials returns `{ token, employee: { id, fullName, role } }` with HTTP 200.
2. `POST /api/auth/login` with invalid credentials returns HTTP 401.
3. Protected route called without token returns HTTP 401.
4. Protected route called with wrong role returns HTTP 403.
5. `npm --prefix backend test` passes all auth tests.
6. `npm --prefix backend run build` exits 0.

---

### INC-03 — Customer & Vehicle CRUD API

**Status:** completed

**Goal:** Implement full CRUD for `Customer` and `Vehicle` with soft-delete and search/lookup capabilities.

**Dependencies:** INC-01, INC-02.

**Scope / Key Files:**
- `backend/src/routes/customers.ts` — `GET /api/customers` (search by `name`, `phone`), `POST /api/customers`, `GET /api/customers/:id`, `PATCH /api/customers/:id`, `DELETE /api/customers/:id` (soft-delete).
- `backend/src/routes/vehicles.ts` — `GET /api/vehicles` (search by `vin`, `licensePlate`), `POST /api/vehicles`, `GET /api/vehicles/:id`, `PATCH /api/vehicles/:id`, `DELETE /api/vehicles/:id` (soft-delete).
- `GET /api/customers/:id/vehicles` — list active vehicles for a customer.
- `backend/src/index.ts` — mount customer and vehicle routers.
- `backend/tests/customers.test.ts`, `backend/tests/vehicles.test.ts`.

**Business Rules Enforced:**
- All list/search endpoints exclude `deletedAt IS NOT NULL` records by default.
- Soft-delete sets `deletedAt = new Date()` and returns HTTP 200 with the updated record.
- `vin` uniqueness validated (409 on conflict).

**Completion Criteria:**
1. POST creates a customer, GET by ID retrieves it, PATCH updates it, DELETE soft-deletes it.
2. Soft-deleted customer does not appear in list/search results.
3. Vehicle linked to a customer can be fetched via `GET /api/customers/:id/vehicles`.
4. Searching by partial `phone` or `fullName` returns matching non-deleted customers.
5. Searching by `vin` or `licensePlate` returns the correct vehicle.
6. Duplicate `vin` returns HTTP 409.
7. `npm --prefix backend test` passes all customer/vehicle tests.
8. `npm --prefix backend run build` exits 0.

---

### INC-03a — Customer & Vehicle Test Infrastructure Fix

**Status:** completed

**Goal:** Fix the test suite for Customer and Vehicle CRUD so that it is fully deterministic and passes on every consecutive run. The production route code (INC-03) is already correct; only the test helper infrastructure is broken.

**Dependencies:** INC-03.

**Root Cause (from 3-attempt failure history):**
- After switching `afterAll` to soft-deletes (required by CLAUDE.md), fixed VINs remain in the DB as soft-deleted rows. Because `Vehicle.vin` has a `@@unique` constraint that includes soft-deleted rows, a second test run attempts to INSERT the same VINs and hits a Prisma P2002 unique-violation.
- When a `POST /api/vehicles` request fails during the test, `res.body.id` is `undefined`; pushing that into `createdVehicleIds` causes `PrismaClientValidationError` in the `afterAll` `updateMany` call.

**Scope / Key Files:**
- `backend/tests/customers.test.ts`
  - `beforeAll`: reset the test database to a clean state before the suite runs. Use `npx prisma migrate reset --force --skip-seed` (or delete `backend/prisma/test.db` then run `npx prisma migrate deploy`) so every run starts from an empty schema.
  - `afterAll`: filter the collected ID array before `updateMany` — `ids.filter((id): id is string => typeof id === 'string')` — so that undefined entries from failed creates are excluded.
- `backend/tests/vehicles.test.ts`
  - Apply identical `beforeAll` DB-reset and `afterAll` ID-guard changes.

**Completion Criteria:**
1. `npm --prefix backend test` passes all 70 tests on the FIRST run.
2. `npm --prefix backend test` passes all 70 tests on the SECOND consecutive run without any manual DB cleanup (determinism check).
3. `npm --prefix backend run build` exits 0.

---

### INC-04 — Service & Part Catalog API

**Status:** completed

**Goal:** Implement full CRUD for the price-list (`Service`) and inventory catalog (`Part`).

**Dependencies:** INC-01, INC-02.

**Scope / Key Files:**
- `backend/src/routes/services.ts` — `GET/POST/PATCH/DELETE /api/services`.
- `backend/src/routes/parts.ts` — `GET/POST/PATCH/DELETE /api/parts`.
- `backend/src/index.ts` — mount service and part routers.
- `backend/tests/catalog.test.ts`.

**Implementation Notes (from Discovered Deviations):**
- `catalog.test.ts` must use the `createTestPrisma()` helper with `PrismaLibSql` adapter (see Architecture section).
- `Service` and `Part` have NO `deletedAt` field — they are hard-deleted. `afterAll` cleanup may use `service.deleteMany` and `part.deleteMany` without violating CLAUDE.md (the hard-delete prohibition applies only to `Customer` and `Vehicle`).
- Use uniquely prefixed test codes/SKUs (e.g. `'TEST-SVC-01'`, `'TEST-PART-01'`) so that if cleanup fails, the next run can still upsert or the conflict is obvious.
- Route handlers must cast `req.params['id'] as string` explicitly (`@types/express` v5 pattern).

**Completion Criteria:**
1. Full CRUD for both entities works with correct HTTP status codes.
2. `code` uniqueness on `Service` and `sku` uniqueness on `Part` return HTTP 409 on conflict.
3. Only `ADMIN` or `ADVISOR` role can create/update/delete catalog entries.
4. `npm --prefix backend test` passes catalog tests.
5. `npm --prefix backend run build` exits 0.

---

### INC-04a — Catalog Test Cleanup Fix (soft-delete compliance)

**Status:** completed

**Goal:** Fix `backend/tests/catalog.test.ts` so that all `Customer` and `Vehicle` records created during the test suite are cleaned up via soft-delete (`updateMany` with `{ deletedAt: new Date() }`) rather than hard-delete, bringing the test file into compliance with CLAUDE.md's global constraint. The production route files (`services.ts`, `parts.ts`) are already correct and must NOT be modified.

**Dependencies:** INC-04.

**Root Cause (from 3-attempt failure history):**
- Attempt 1: `DELETE /api/services/:id` and `DELETE /api/parts/:id` silently nulled `LineItem` FK references (Prisma `SetNull` behaviour) instead of returning HTTP 409 when referenced.
- Attempt 2: A `lineItem.count` guard was added to both delete handlers but no test verified it; TODO comments deferred the test, violating project rules.
- Attempt 3: Guard tests were added with a full `Customer -> Vehicle -> WorkOrder -> LineItem` fixture chain, but `afterAll` cleanup at lines 111-114 and `beforeEach` cleanup inside the "when service has line items" and "when part has line items" describe blocks (around lines 418-420 and 849-851) used `testPrisma.vehicle.deleteMany(...)` and `testPrisma.customer.deleteMany(...)` — hard-deletes of `Customer`/`Vehicle`, which is forbidden by CLAUDE.md.

**Scope / Key Files:**
- `backend/tests/catalog.test.ts` — the ONLY file to change.
  - `afterAll` (around lines 111-114): replace `testPrisma.vehicle.deleteMany(...)` and `testPrisma.customer.deleteMany(...)` with `testPrisma.vehicle.updateMany({ where: { id: { in: <ids> } }, data: { deletedAt: new Date() } })` and the equivalent for customers. Guard each call with an ID filter: `ids.filter((id): id is string => typeof id === 'string')`.
  - `beforeEach` inside "when service has line items" (around lines 418-420): replace any `vehicle.deleteMany` / `customer.deleteMany` with `updateMany`-based soft-deletes — OR switch to per-run unique identifiers (e.g., `` vin: `DEL-SVC-${Date.now()}` ``) so no cleanup is needed between iterations.
  - `beforeEach` inside "when part has line items" (around lines 849-851): same treatment as above.
  - No other logic changes: guard conditions, HTTP assertions, and all other DB cleanup (`employee.deleteMany`, `workOrder.deleteMany`, `lineItem.deleteMany`, `service.deleteMany`, `part.deleteMany`) remain as-is.

**Completion Criteria:**
1. `grep -n "deleteMany" backend/tests/catalog.test.ts` shows zero lines that reference `customer` or `vehicle` as the model being deleted (only `employee`, `workOrder`, `lineItem`, `service`, and `part` deleteMany calls are permitted).
2. `npm --prefix backend test` passes all 128 tests on the FIRST run.
3. `npm --prefix backend test` passes all 128 tests on the SECOND consecutive run without any manual DB cleanup (determinism check).
4. `npm --prefix backend run build` exits 0.

---

### INC-05 — WorkOrder State Machine

**Status:** completed

**Goal:** Implement `WorkOrderStateMachine` as the sole module controlling all status transitions, with full unit test coverage of valid edges, invalid skips, guards, and rollbacks.

**Dependencies:** INC-01, INC-02.

**Scope / Key Files:**
- `backend/src/services/WorkOrderStateMachine.ts` — transition table, guards, `transition(workOrder, targetStatus, actor, reason?)` function.
- `backend/src/services/AuditLogService.ts` — `record(tx, workOrderId, actorId, action, fromValue, toValue, reason?)`.
- `backend/tests/stateMachine.test.ts` — comprehensive unit tests.

**Implementation Notes (from Discovered Deviations):**
- `AuditLogService.record` accepts a Prisma transaction client (`tx`) as its first argument. When called from within `prisma.$transaction(async (tx) => { ... })`, the `tx` client is already scoped to the LibSQL adapter connection — no extra adapter setup is needed inside the transaction callback.
- `stateMachine.test.ts` must decide between two approaches:
  - **Integration approach (recommended):** Use `createTestPrisma()` with `PrismaLibSql` adapter to seed a minimal `WorkOrder` + `Employee`, then call the state machine against a real `prisma.$transaction`. Run `npx prisma migrate deploy` in `beforeAll`.
  - **Unit/mock approach:** Mock the `tx` object passed to `AuditLogService.record`. Simpler setup but requires a mock matching the Prisma transaction client interface.
- The transition function signature `transition(workOrder, targetStatus, actor, reason?)` must work with the `WorkOrder` and `Employee` types generated by `@prisma/client` from the current schema. Confirm field names (`status`, `totalAmount`, `paidAmount`, `cancelReason`) against the actual schema before coding.

**Transition Table:**
```
APPOINTMENT  -> WORK_ORDER, CANCELLED*
WORK_ORDER   -> IN_PROGRESS, CANCELLED*
IN_PROGRESS  -> ON_HOLD, READY
ON_HOLD      -> IN_PROGRESS
READY        -> PAID (guard: totalAmount - paidAmount === 0)
PAID         -> CLOSED
CLOSED       -> (terminal)
CANCELLED    -> (terminal)
```
`*` Requires non-empty `cancelReason`.
Admin rollbacks: any state -> any earlier state, requires `reason`.

**Guards:**
- `CANCELLED` from `IN_PROGRESS`, `ON_HOLD`, `READY`, `PAID`, or `CLOSED` is forbidden for all roles.
- `PAID` transition: blocked if `totalAmount - paidAmount !== 0`.
- Backward transitions: forbidden unless actor role is `ADMIN` and `reason` is provided.
- Terminal states: no transitions out for non-ADMIN.

**Completion Criteria:**
1. All valid forward transitions succeed and produce an `AuditLog` entry.
2. `CANCELLED` from post-`WORK_ORDER` states is rejected with a descriptive error.
3. `PAID` with unpaid balance is rejected with HTTP 409 semantics.
4. Admin rollback writes an `AuditLog` with `action: ROLLBACK`.
5. Non-admin rollback attempt is rejected.
6. Skip transitions (e.g., `APPOINTMENT` -> `IN_PROGRESS`) are rejected.
7. 100% branch coverage on `WorkOrderStateMachine.ts` as reported by Vitest.
8. `npm --prefix backend test` passes all state machine tests.
9. `npm --prefix backend run build` exits 0.

---

### INC-06 — WorkOrder & LineItem API

**Status:** completed

**Goal:** Implement CRUD for `WorkOrder` and `LineItem`, including automatic `totalAmount` recalculation inside a DB transaction whenever line items change.

**Dependencies:** INC-01, INC-02, INC-03, INC-03a, INC-04, INC-05.

**Scope / Key Files:**
- `backend/src/services/TotalCalculator.ts` — `recalculate(tx, workOrderId)` sums `LineItem.subtotal` and updates `WorkOrder.totalAmount`, writing an `AuditLog` entry if the total changed.
- `backend/src/routes/workOrders.ts` — `GET /api/work-orders` (filter: `status`, `mechanicId`, `vehicleId`, `dateFrom`, `dateTo`), `POST /api/work-orders`, `GET /api/work-orders/:id`, `PATCH /api/work-orders/:id` (fields: `complaint`, `diagnosticNotes`, `mechanicId`), `POST /api/work-orders/:id/transition`.
- `backend/src/routes/lineItems.ts` — `POST /api/work-orders/:id/line-items`, `PATCH /api/work-orders/:id/line-items/:itemId`, `DELETE /api/work-orders/:id/line-items/:itemId`.
- `backend/src/index.ts` — mount routers.
- `backend/tests/workOrders.test.ts`.

**Business Rules Enforced:**
- `POST /api/work-orders/:id/transition` calls `WorkOrderStateMachine.transition(...)`.
- Adding/editing/removing a line item calls `TotalCalculator.recalculate(...)` in the same transaction.
- `LineItem.subtotal` is always stored as `quantity * unitPrice`.
- Mechanics can only add/edit/delete line items on orders assigned to them.

**Implementation Notes (from Forward Validation after INC-05):**
1. **Transition route — DB read required:** Before calling `WorkOrderStateMachine.transition(workOrder, targetStatus, actor, reason?)`, the route must fetch a full `WorkOrder` object from the DB (e.g., `const workOrder = await prisma.workOrder.findUnique({ where: { id } })`). Return HTTP 404 if null. The state machine re-reads from DB inside its transaction for guard consistency, but TypeScript requires the full `WorkOrder` type at the call site.
2. **Transition route — error handling:** Wrap the `WorkOrderStateMachine.transition(...)` call in a try/catch. On `WorkOrderStateMachineError`, respond with `err.statusCode` (400, 403, 404, or 409) and `{ error: err.message }`. Do not hard-code a fixed status; always read `err.statusCode`.
3. **TotalCalculator AuditLog action string:** `TotalCalculator.recalculate(tx, workOrderId)` must call `AuditLogService.record(tx, workOrderId, actorId, 'AMOUNT_CHANGE', String(oldTotal), String(newTotal))` when `totalAmount` changes. Use the string `'AMOUNT_CHANGE'` to stay consistent with the payment recording convention established in INC-07. The `actorId` can be passed as an extra argument or looked up from the transaction context — recommend adding `actorId: string` as a third parameter to `recalculate(tx, workOrderId, actorId)`.

**Completion Criteria:**
1. Creating a work order with status `APPOINTMENT` succeeds.
2. Transitioning through the main chain advances status.
3. Adding a line item recalculates and persists `WorkOrder.totalAmount`.
4. Removing a line item recalculates and persists `WorkOrder.totalAmount`.
5. Mechanic cannot modify a work order they are not assigned to (HTTP 403).
6. `GET /api/work-orders` with `status=IN_PROGRESS` returns only in-progress orders.
7. `npm --prefix backend test` passes all work order tests.
8. `npm --prefix backend run build` exits 0.

---

### INC-06a — WorkOrder Test Infrastructure Fix (determinism)

**Status:** completed

**Goal:** Make the backend test suite fully deterministic across consecutive runs. The production code from INC-06 is correct; only the test infrastructure causes non-determinism.

**Dependencies:** INC-06.

**Root Cause (from 3-attempt failure history):**
1. `globalSetup.ts` runs `migrate deploy` but does NOT delete the existing `test.db` first. Run 2 therefore starts with leftover data from Run 1, causing unique-constraint collisions and timeout errors on employee upserts.
2. `catalog.test.ts` `afterAll` deletes employees before ensuring that `LineItem` rows referencing those employees are cleaned up, triggering a foreign-key constraint violation.
3. Cross-file data contamination: employees created by one test file conflict with upserts in other test files when leftover data persists.

**Scope / Key Files:**
- `backend/tests/globalSetup.ts` — delete `test.db` (and `-journal`, `-wal`, `-shm` variants) before running `npx prisma migrate deploy` so every test run begins with a clean database:
  ```typescript
  import { execSync } from 'child_process';
  import path from 'path';
  import fs from 'fs';

  export default function setup() {
    const testDbPath = path.resolve(__dirname, '../prisma/test.db');
    for (const ext of ['', '-journal', '-wal', '-shm']) {
      const f = testDbPath + ext;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    execSync('npx prisma migrate deploy', {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env },
      stdio: 'pipe'
    });
  }
  ```
- `backend/tests/catalog.test.ts` `afterAll` — before deleting employees, delete all `LineItem` rows that reference those employees (`performerId: { in: guardEmployeeIds }`) and all `WorkOrder` rows created by guard tests, so the FK constraint is never violated. No production code changes.

**No production source file is modified in this increment.**

**Completion Criteria:**
1. `npm --prefix backend test` passes all 208 tests on the FIRST run.
2. `npm --prefix backend test` passes all 208 tests on the SECOND consecutive run without any manual DB cleanup (determinism check).
3. `npm --prefix backend run build` exits 0.

---

### INC-07 — Payment API

**Status:** pending

**Goal:** Implement payment recording and enforce the zero-balance guard before the `PAID` transition.

**Dependencies:** INC-05, INC-06, INC-06a.

**Scope / Key Files:**
- `backend/src/routes/payments.ts` — `POST /api/work-orders/:id/payments`, `GET /api/work-orders/:id/payments`.
- `backend/src/index.ts` — mount payments router.
- `backend/tests/payments.test.ts`.

**Business Rules Enforced:**
- Recording a payment increments `WorkOrder.paidAmount` in a transaction and writes an `AuditLog` entry (`action: AMOUNT_CHANGE`).
- `paidAmount` cannot exceed `totalAmount`.
- Only `ADMIN` or `ADVISOR` may record payments.
- `POST /api/work-orders/:id/transition` to `PAID` reads the latest `paidAmount` and blocks if balance > 0.

**Completion Criteria:**
1. Payment recording increments `paidAmount` and returns updated work order.
2. Overpayment (exceeding `totalAmount`) returns HTTP 400.
3. `PAID` transition succeeds when `totalAmount === paidAmount`.
4. `PAID` transition fails with HTTP 409 when balance > 0.
5. `AuditLog` entry created for every payment.
6. `npm --prefix backend test` passes all payment tests.
7. `npm --prefix backend run build` exits 0.

---

### INC-08 — AuditLog & Vehicle History API

**Status:** pending

**Goal:** Expose audit log and vehicle visit history endpoints.

**Dependencies:** INC-05, INC-06, INC-06a, INC-07.

**Scope / Key Files:**
- `backend/src/routes/auditLog.ts` — `GET /api/work-orders/:id/audit-log`.
- Addition to `backend/src/routes/vehicles.ts` — `GET /api/vehicles/:id/history` returning chronological list of work orders with their line items, payments, and audit log entries.
- `backend/tests/history.test.ts`.

**Completion Criteria:**
1. `GET /api/work-orders/:id/audit-log` returns all log entries in chronological order.
2. `GET /api/vehicles/:id/history` returns all work orders (any status) sorted by `intakeDate` desc, with mileage progression visible.
3. Status transitions, amount changes, and rollbacks all appear in the audit log.
4. `npm --prefix backend test` passes history tests.
5. `npm --prefix backend run build` exits 0.

---

### INC-09 — RBAC Enforcement

**Status:** pending

**Goal:** Apply and test role-based access control across all existing routes, covering the full permission matrix from `TASK.md`.

**Dependencies:** INC-02, INC-03, INC-03a, INC-04, INC-06, INC-07, INC-08.

**Scope / Key Files:**
- Review and update route files to add `requireRole(...)` to any routes lacking it.
- `backend/tests/rbac.test.ts` — permission matrix tests for all role/endpoint combinations.

**WARNING — CUSTOMER Role Not Implemented:**
The `EmployeeRole` enum (`ADMIN`, `ADVISOR`, `MECHANIC`) has no `CUSTOMER` variant, and the `Customer` entity has no `passwordHash` field. Customer-facing authentication (issuing a JWT for a customer) is therefore not possible with the current schema. Completion criteria #4 below cannot be satisfied as originally written.

**Resolution for the implementer — choose one of:**
- **Option A (scope down, recommended for v1):** Skip the CUSTOMER column entirely in INC-09. Adjust completion criteria #4 to: "CUSTOMER auth is deferred to a future increment; this test covers ADMIN, ADVISOR, and MECHANIC only." Mark the CUSTOMER column in the matrix as "— (deferred)".
- **Option B (extend schema):** Add `CUSTOMER` to `EmployeeRole` enum and `passwordHash String?` to the `Customer` model, run a new migration, add a customer login route, then implement the customer access rules. This adds schema migration work outside the original INC-09 scope and should be tracked as an escalation if pursued.

**Permission Matrix (v1 — ADMIN/ADVISOR/MECHANIC scope):**
| Resource | ADMIN | ADVISOR | MECHANIC | CUSTOMER |
|---|---|---|---|---|
| Customers CRUD | full | full | read | — (deferred) |
| Vehicles CRUD | full | full | read | — (deferred) |
| Catalog CRUD | full | full | read | — |
| WorkOrder create | yes | yes | — | — |
| WorkOrder transition | yes | yes | limited* | — |
| LineItems create/edit | yes | yes | assigned only | — |
| Payment record | yes | yes | — | — |
| Admin rollback | yes | — | — | — |
| AuditLog read | yes | yes | own assigned | — |
| Vehicle history read | yes | yes | yes | — (deferred) |

`*` Mechanic may transition: `WORK_ORDER->IN_PROGRESS`, `IN_PROGRESS->ON_HOLD`, `ON_HOLD->IN_PROGRESS`, `IN_PROGRESS->READY`.

**Completion Criteria:**
1. Each forbidden role/endpoint combination returns HTTP 401 or 403.
2. `MECHANIC` can transition assigned orders through their allowed states.
3. `MECHANIC` cannot perform admin rollback.
4. ~~`CUSTOMER` can read their own vehicles and history but cannot create/modify records.~~ **DEFERRED** — Customer authentication is not in scope for v1 (EmployeeRole has no CUSTOMER variant; Customer entity has no passwordHash).
5. `npm --prefix backend test` passes all RBAC tests.
6. `npm --prefix backend run build` exits 0.

---

### INC-10 — Frontend Layout, Routing & Auth

**Status:** pending

**Goal:** Establish the frontend application shell: persistent navigation layout, React Router routes for all main pages, an `AuthContext`, a login page, and the base API client helper.

**Dependencies:** INC-02 (login endpoint must exist).

**Scope / Key Files:**
- `frontend/src/api/client.ts` — base `apiFetch` helper that injects `Authorization` header from stored token; exports typed error handling.
- `frontend/src/contexts/AuthContext.tsx` — `AuthProvider` with `login`, `logout`, `currentUser`, `token`.
- `frontend/src/pages/LoginPage.tsx` — login form wired to `POST /api/auth/login`.
- `frontend/src/components/Layout.tsx` — sidebar/top-nav with links; shows current user and logout button.
- `frontend/src/App.tsx` — declare all routes (protected with auth check).
- `frontend/tests/AuthContext.test.tsx` — unit tests for auth context.

**Routes:**
```
/login
/customers
/customers/:id
/vehicles/:id
/work-orders
/work-orders/:id
```

**Completion Criteria:**
1. Unauthenticated user is redirected to `/login`.
2. Successful login stores token in `AuthContext` and navigates to `/customers`.
3. Layout renders nav links; active link is highlighted.
4. Logout clears the token and redirects to `/login`.
5. `npm --prefix frontend test` passes auth context tests.
6. `npm --prefix frontend run build` exits 0.

---

### INC-11 — Frontend Customer & Vehicle Views

**Status:** pending

**Goal:** Implement Customer list, Customer detail, and Vehicle detail pages consuming the backend API.

**Dependencies:** INC-03, INC-03a, INC-10.

**Scope / Key Files:**
- `frontend/src/api/customers.ts` — typed wrappers for customer/vehicle endpoints.
- `frontend/src/pages/CustomersPage.tsx` — searchable list with "New Customer" button; shows loading/empty/error states.
- `frontend/src/pages/CustomerDetailPage.tsx` — customer info card, linked vehicles, and visit timeline.
- `frontend/src/pages/VehicleDetailPage.tsx` — vehicle info, full job history (mileage progression), and audit trail.
- `frontend/src/components/CustomerForm.tsx`, `VehicleForm.tsx` — create/edit forms with validation.
- `frontend/tests/CustomersPage.test.tsx`.

**Completion Criteria:**
1. Customer list loads, shows search input, and filters results by name or phone.
2. Clicking a customer navigates to their detail page showing their vehicles.
3. "New Customer" form submits and new customer appears in the list.
4. Soft-deleted customers do not appear in the list.
5. Vehicle detail page shows work order history sorted chronologically.
6. Loading and error states are visible (spinner and error message respectively).
7. `npm --prefix frontend test` passes customer/vehicle tests.
8. `npm --prefix frontend run build` exits 0.

---

### INC-12 — Frontend Work Order Views

**Status:** pending

**Goal:** Implement the Work Orders list (filterable) and Work Order detail/form (line items, payments, state transitions).

**Dependencies:** INC-06, INC-07, INC-10.

**Scope / Key Files:**
- `frontend/src/api/workOrders.ts` — typed wrappers for work order, line item, and payment endpoints.
- `frontend/src/api/catalog.ts` — typed wrappers for services and parts endpoints.
- `frontend/src/pages/WorkOrdersPage.tsx` — table with filter controls (status, date range, mechanic, vehicle); "New Work Order" button.
- `frontend/src/pages/WorkOrderDetailPage.tsx` — complaint/diagnostic notes fields, line items table with inline add/remove, live running total, payment recording panel, state transition buttons (disabled when not permitted based on current status and user role), and audit log section.
- `frontend/src/components/LineItemForm.tsx` — service/part selector from catalog with quantity and unit price.
- `frontend/src/components/StatusBadge.tsx` — colored badge per status.
- `frontend/tests/WorkOrderDetailPage.test.tsx`.

**Completion Criteria:**
1. Work Orders list shows all orders with status badges; filters reduce the list correctly.
2. Adding a line item (service or part) updates the displayed total without a page reload.
3. Removing a line item updates the displayed total.
4. Payment recording panel shows remaining balance; recording a payment updates `paidAmount`.
5. State transition buttons reflect allowed transitions for the current user's role; forbidden transitions are hidden or disabled.
6. Transitioning to `PAID` with an outstanding balance shows an error message.
7. Admin rollback button is visible only for `ADMIN` role.
8. Audit log section lists all changes in chronological order.
9. `npm --prefix frontend test` passes work order tests.
10. `npm --prefix frontend run build` exits 0.

---

### INC-13 — Frontend Global Search

**Status:** pending

**Goal:** Add a global search bar in the layout header that queries customers by name/phone and vehicles by VIN/license plate, displaying quick results with navigation links.

**Dependencies:** INC-03, INC-03a, INC-10, INC-11.

**Scope / Key Files:**
- `frontend/src/components/SearchBar.tsx` — debounced input that queries `GET /api/customers?name=` and `GET /api/vehicles?vin=` / `?licensePlate=`; renders a dropdown of results.
- Integrate `SearchBar` into `frontend/src/components/Layout.tsx`.
- `frontend/tests/SearchBar.test.tsx`.

**Completion Criteria:**
1. Typing at least 2 characters triggers a debounced API search (no more than 1 request per 300 ms).
2. Results show customer names and vehicle plates/VINs.
3. Clicking a result navigates to the correct customer or vehicle detail page.
4. Empty state shows "No results found."
5. `npm --prefix frontend test` passes search bar tests.
6. `npm --prefix frontend run build` exits 0.

---

### INC-14 — Full Build & Integration Verification

**Status:** pending

**Goal:** Run the complete build and full test suite end-to-end to confirm all increments integrate cleanly.

**Dependencies:** All prior increments.

**Scope / Key Files:**
- No new code; this increment verifies integration.
- Fix any type errors or test failures revealed during the full build.

**Completion Criteria:**
1. `npm run build` (root) exits 0, compiling both backend and frontend without TypeScript errors.
2. `npm --prefix backend test` exits 0 with all tests passing.
3. `npm --prefix frontend test` exits 0 with all tests passing.
4. `npx --prefix backend prisma validate` exits 0.
5. No `console.error` output during the test run related to unhandled promises or missing environment variables.

---

## Plan Changelog

| Date | Mode | Target | Summary of Change |
|---|---|---|---|
| 2026-12-18 | Mode 1 - Initial Planning | INC-01 through INC-14 | Created initial 14-increment plan covering Prisma schema, auth, CRUD APIs, state machine, payments, audit log, RBAC, and full frontend implementation. |
| 2026-12-20 | Mode 3 - Escalation | INC-03 | INC-03 failed 3 times due to test infrastructure issues (not route logic). Root causes: (1) fixed VINs collide on second run because soft-deleted rows still hold the unique index; (2) undefined IDs pushed into afterAll cleanup arrays cause PrismaClientValidationError. Resolution: inserted INC-03a (pending) to fix beforeAll DB-reset and afterAll ID-guard in both test files. Updated dependencies of INC-06, INC-09, INC-11, INC-13 to include INC-03a. |
| 2026-12-20 | Mode 2 - Forward Validation | INC-04 through INC-09 | Validated remaining pending increments after INC-01, INC-02, INC-03, INC-03a. Deviations documented: (1) Prisma 7 LibSQL adapter required in all PrismaClient instantiations including test files — added "Discovered Deviations" subsection to Architecture and "Implementation Notes" to INC-04 and INC-05. (2) CRITICAL gap in INC-09: EmployeeRole enum has no CUSTOMER variant and Customer entity has no passwordHash, making completion criteria #4 (customer auth) unimplementable with current schema — INC-09 updated to defer CUSTOMER auth and scope down permission matrix to ADMIN/ADVISOR/MECHANIC only. (3) @types/express v5 params cast pattern and Service/Part hard-delete allowance noted in INC-04. No increment order changes; no new increments added. |
| 2026-12-20 | Mode 3 - Escalation | INC-04 | INC-04 failed 3 times. Attempts 1-2 failed code review (missing 409 guard, then missing guard test). Attempt 3 introduced the guard tests but used hard-deletes of Customer/Vehicle in afterAll and beforeEach cleanup, violating CLAUDE.md's global non-negotiable constraint. Production route files (services.ts, parts.ts) are correct; only catalog.test.ts cleanup is broken. Resolution: inserted INC-04a (pending, depends on INC-04) to replace all Customer/Vehicle deleteMany calls in catalog.test.ts with updateMany soft-deletes (or per-run unique identifiers). INC-05+ dependencies unchanged. |
| 2026-12-20 | Mode 2 - Forward Validation | INC-06 | Forward validation after INC-04, INC-04a, INC-05. INC-07 and INC-08 valid as-is. Added "Implementation Notes" to INC-06: (1) transition route must DB-fetch full WorkOrder before calling WorkOrderStateMachine.transition() — TypeScript requires the WorkOrder type even though the state machine re-reads internally; (2) transition route must catch WorkOrderStateMachineError and use err.statusCode (400/403/404/409) for the HTTP response; (3) TotalCalculator.recalculate must use action: 'AMOUNT_CHANGE' and accept an actorId parameter, consistent with INC-07 payment recording. No increment order or dependency changes. |
| 2026-12-20 | Mode 3 - Escalation | INC-06 | INC-06 failed 3 times. Attempts 1-2 had production route code MAJORs (SQLite timeouts, missing FK validation, advisorId sourced from body, missing PATCH mechanicId, unvalidated GET query params). Attempt 3 fixed all production code (all code-review checks pass) but the test suite became non-deterministic: Run 1 passes 208/208; Run 2 fails because (a) globalSetup.ts does not delete test.db before migrate deploy so leftover data from Run 1 persists, (b) catalog.test.ts afterAll deletes employees before cleaning up LineItems that reference them (FK violation), (c) cross-file employee upserts timeout on a dirty database. Resolution: inserted INC-06a (pending, depends on INC-06) to fix globalSetup.ts (delete test.db before migrate deploy) and catalog.test.ts afterAll cleanup order. Updated INC-07 and INC-08 to depend on INC-06a. No production source files are modified in INC-06a. |
