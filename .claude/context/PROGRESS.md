# Progress Log

## INC-01 — Prisma Schema & Database Setup
- Status: completed
- Date: 2026-12-20
- Outcome: Schema validated, migration created (20261220070540_init), prisma.ts singleton created, build passes.
- Tests: N/A (no tests for this increment)
- Notes: Schema was pre-written. Two fixes required for Prisma 7.10.1 compatibility:
  1. Removed `url = env("DATABASE_URL")` from datasource block in schema.prisma; moved URL config to new `backend/prisma.config.ts` using `defineConfig` from `prisma/config`.
  2. Fixed duplicate `@unique` + `@@unique([vin])` on Vehicle.vin (kept only `@@unique`).
  3. Installed `@prisma/adapter-libsql` and `@libsql/client` for Prisma 7 SQLite support.
  4. Created `backend/src/prisma.ts` as a singleton PrismaClient using `datasourceUrl` option (Prisma 7 generated client allows this without an adapter for SQLite WASM engine).
- Files changed:
  - `backend/prisma/schema.prisma` — removed `url` from datasource, removed duplicate `@unique` on vin
  - `backend/prisma.config.ts` — new file, Prisma 7 config with datasource URL for migrate CLI
  - `backend/src/prisma.ts` — new file, singleton PrismaClient export
  - `backend/package.json` — added `@prisma/adapter-libsql` and `@libsql/client` dependencies
  - `backend/prisma/migrations/20261220070540_init/migration.sql` — initial migration SQL
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)

## INC-01 — Retry 2 Fixes (2026-12-20)
- Status: all blocking issues resolved
- Issues fixed:
  1. CRITICAL: Untracked `backend/.env` from git index via `git rm --cached backend/.env`
  2. MAJOR: Prisma runtime mismatch — regenerated client with `npx prisma generate`; generated client now references `@prisma/client/runtime/client.js` correctly
  3. MAJOR: Updated `backend/src/prisma.ts` to use `PrismaLibSql` driver adapter instead of removed `datasourceUrl` constructor option (Prisma 7 no longer accepts `datasourceUrl`)
  4. MAJOR: Added `.gitignore` patterns to root `.gitignore`: `*.db`, `*.db-journal`, `.env`, `dist/`, `node_modules/`
  5. REQUIRED: Created `backend/.env.example` with `DATABASE_URL` and `JWT_SECRET` placeholders
- Verifications passed:
  1. `npx prisma validate` exits 0
  2. `npm --prefix backend run build` exits 0 (no TypeScript errors)
  3. `node -e "require('@prisma/client')"` → OK
  4. `git ls-files --cached | grep backend/.env` → empty (not tracked)
  5. `git check-ignore -v backend/dev.db` → `.gitignore:9:*.db backend/dev.db` (ignored)
- Files changed:
  - `backend/src/prisma.ts` — switched to PrismaLibSql adapter pattern
  - `.gitignore` — added db/env/dist/node_modules patterns
  - `backend/.env.example` — new file with example env vars

## INC-02 — Auth Middleware & Employee Seed
- Status: completed
- Date: 2026-12-20
- Outcome: JWT auth middleware, login endpoint, seed script, and auth tests all passing.
- Tests: 12/12 auth tests pass (vitest run)
- Notes: Added email field to Employee model via migration (add-employee-email). Prisma 7 seed config is in `prisma.config.ts` (migrations.seed), not package.json. Vitest env vars set in `vitest.config.ts` to ensure test DB is used before module-level code runs.
- Files changed:
  - `backend/prisma/schema.prisma` — added `email String @unique` to Employee model
  - `backend/prisma/migrations/20261220071526_add_employee_email/migration.sql` — new migration
  - `backend/prisma.config.ts` — added `migrations.seed` for Prisma 7 seed command
  - `backend/package.json` — added jsonwebtoken, bcryptjs, zod (deps); @types/jsonwebtoken, @types/bcryptjs, supertest, @types/supertest (devDeps); prisma.seed script entry
  - `backend/src/middleware/auth.ts` — new file: verifyToken middleware and requireRole factory
  - `backend/src/routes/auth.ts` — new file: POST /api/auth/login with zod validation
  - `backend/prisma/seed.ts` — new file: seeds 3 employees (ADMIN, ADVISOR, MECHANIC)
  - `backend/src/index.ts` — added dotenv/config import and mounted authRouter at /api/auth
  - `backend/tests/auth.test.ts` — new file: 12 tests covering all completion criteria
  - `backend/vitest.config.ts` — new file: sets DATABASE_URL and JWT_SECRET for tests
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)

## INC-02 — Code Review Fixes (Retry 2, 2026-12-20)
- Status: all issues resolved
- Issues fixed:
  1. MAJOR: Wrapped `prisma.employee.findUnique` and `bcrypt.compare` calls in try/catch in `backend/src/routes/auth.ts`; returns `500 Internal server error` on failure (Express 4 does not forward unhandled promise rejections)
  2. MAJOR: Added global Express error handler (4-arg form) to `backend/src/index.ts` after all routes; imported `NextFunction` from express
  3. MINOR: Replaced hardcoded `cwd: '/Users/islomboynazarov/...'` in `backend/tests/auth.test.ts` with `cwd: path.resolve(__dirname, '..')` using `import path from 'path'`
  4. MINOR: Untracked `backend/prisma/test.db` from git index via `git rm --cached`
  5. MINOR: Untracked `backend/dist/` (all 40 files) from git index via `git rm -r --cached`
- Files changed:
  - `backend/src/routes/auth.ts` — added try/catch around async DB/bcrypt calls
  - `backend/src/index.ts` — added global error handler; imported NextFunction
  - `backend/tests/auth.test.ts` — replaced hardcoded cwd path; added `import path from 'path'`
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result: 12/12 tests pass (`npm --prefix backend test`)

## INC-03 — Customer & Vehicle CRUD API
- Status: completed
- Date: 2026-12-20
- Outcome: Full CRUD for Customer and Vehicle with soft-delete and search. All tests passing.
- Tests: 66/66 total (28 customer tests + 26 vehicle tests + 12 auth tests). Customer tests: create/GET/PATCH/DELETE, soft-delete filtering, partial name/phone search, vehicles by customer, RBAC (mechanic 403 on writes). Vehicle tests: create/GET/PATCH/DELETE, duplicate VIN 409, soft-delete filtering, partial VIN/licensePlate search, RBAC (mechanic 403 on writes), 501 on history endpoint.
- Notes:
  1. `@types/express` v5 changed `ParamsDictionary` to `{ [key: string]: string | string[] }`, requiring explicit casts `req.params['id'] as string` in all route handlers.
  2. SQLite database locking under parallel Vitest execution required adding `pool: 'forks'` with `singleFork: true` to `vitest.config.ts` so test files run sequentially.
  3. `GET /api/vehicles/:id/history` returns 501 (deferred to INC-08).
- Files changed:
  - `backend/src/routes/customers.ts` — new file: full CRUD for Customer with soft-delete and search
  - `backend/src/routes/vehicles.ts` — new file: full CRUD for Vehicle with soft-delete, VIN uniqueness, and search
  - `backend/src/index.ts` — mounted customersRouter and vehiclesRouter
  - `backend/tests/customers.test.ts` — new file: 28 tests covering all acceptance criteria
  - `backend/tests/vehicles.test.ts` — new file: 26 tests covering all acceptance criteria
  - `backend/vitest.config.ts` — added singleFork pool option to prevent SQLite locking
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)

## INC-03 — Code Review Fixes (Retry 2, 2026-12-20)
- Status: both MAJOR blocking issues resolved
- Issues fixed:
  1. MAJOR: `GET /api/customers` query param naming — updated `backend/src/routes/customers.ts` to support both `?name=` (backward compat) and `?fullName=` as search params for `fullName` partial match. The handler now reads both `name` and `fullName` from `req.query` and coalesces them (`fullName` takes precedence).
  2. MAJOR: `POST /api/vehicles` missing customer existence check — added `prisma.customer.findUnique` check before `prisma.vehicle.create`; returns 404 with `{ error: 'Customer not found' }` for both non-existent and soft-deleted customer IDs.
- Tests added:
  - `backend/tests/customers.test.ts` — 2 new tests: `GET /api/customers?fullName=SearchAlive` returns match; `GET /api/customers?fullName=SearchDeleted` excludes soft-deleted customer
  - `backend/tests/vehicles.test.ts` — 2 new tests: `POST /api/vehicles` with non-existent customerId returns 404; `POST /api/vehicles` with soft-deleted customerId returns 404
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result: 70/70 tests pass (12 auth + 30 customer + 28 vehicle)

## INC-04 — Service & Part Catalog API
- Status: completed
- Date: 2026-12-20
- Outcome: Full CRUD for Service and Part with uniqueness constraints, RBAC, and tests passing.
- Tests: 54 new catalog tests + 70 prior = 124 total (all passing on first and second consecutive run)
- Notes:
  1. `Prisma.PrismaClientKnownRequestError` with code `P2002` caught in POST and PATCH handlers to return 409 on duplicate `code` (Service) or `sku` (Part).
  2. Service and Part have no `deletedAt` field; DELETE performs a true hard delete, returning `{ message: 'Deleted' }`. This is explicitly permitted by CLAUDE.md (the hard-delete prohibition applies only to Customer and Vehicle).
  3. `afterAll` in catalog.test.ts uses `deleteMany` on Service and Part plus prefix-based cleanup (`startsWith: 'TEST-SVC-'` / `startsWith: 'TEST-PART-'`) to ensure determinism on repeated runs.
  4. All GET endpoints accessible to MECHANIC role; POST/PATCH/DELETE restricted to ADMIN and ADVISOR (403 on MECHANIC).
- Files changed:
  - `backend/src/routes/services.ts` — new file: full CRUD for Service
  - `backend/src/routes/parts.ts` — new file: full CRUD for Part
  - `backend/src/index.ts` — mounted servicesRouter at /api/services and partsRouter at /api/parts
  - `backend/tests/catalog.test.ts` — new file: 54 tests covering all acceptance criteria
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)

## INC-03 — Code Review Fixes (Retry 3, 2026-12-20)
- Status: CLAUDE.md constraint violation fixed
- Issue fixed:
  1. CRITICAL: `afterAll` cleanup blocks in `backend/tests/customers.test.ts` and `backend/tests/vehicles.test.ts` used `testPrisma.vehicle.deleteMany(...)` and `testPrisma.customer.deleteMany(...)`, which are hard-deletes. CLAUDE.md globally prohibits hard-deleting Customer or Vehicle records. Replaced both with `updateMany({ ..., data: { deletedAt: new Date() } })` (soft-delete). The `employee.deleteMany` calls were left as-is since the constraint only covers Customer and Vehicle.
- Files changed:
  - `backend/tests/customers.test.ts` — afterAll: replaced `vehicle.deleteMany` and `customer.deleteMany` with `vehicle.updateMany` / `customer.updateMany` (soft-delete)
  - `backend/tests/vehicles.test.ts` — afterAll: replaced `vehicle.deleteMany` and `customer.deleteMany` with `vehicle.updateMany` / `customer.updateMany` (soft-delete)
- Verification:
  - `grep -n "deleteMany" backend/tests/customers.test.ts backend/tests/vehicles.test.ts` — only `employee.deleteMany` remains (permitted)
  - `npm --prefix backend test` — 70/70 tests pass (12 auth + 30 customer + 28 vehicle)
  - `npm --prefix backend run build` — exits 0 (no TypeScript errors)

## INC-04a — Catalog Test Cleanup Fix
- Status: completed
- Date: 2026-12-20
- Outcome: Replaced all Customer/Vehicle hard-deletes in catalog.test.ts with soft-deletes. Tests are deterministic.
- Tests: 128/128 on first run, 128/128 on second run

## INC-04a — Catalog Test Cleanup Fix (Retry 2, 2026-12-20)
- Status: completed
- Date: 2026-12-20
- Issue fixed:
  - MAJOR: Service codes ('TEST-SVC-*') and Part SKUs ('TEST-PART-*') used fixed strings with cleanup only in afterAll. If a previous run was interrupted before afterAll ran, the next run would hit 409 on fixture creation, causing cascading test failures.
  - Fix: Added a pre-clean block in the global `beforeAll` AFTER `prisma migrate deploy` and employee upserts but BEFORE any fixture creation. The pre-clean hard-deletes all services with `code startsWith 'TEST-SVC-'` and all parts with `sku startsWith 'TEST-PART-'`.
  - This is acceptable because Service and Part models have no `deletedAt` field; hard-delete is explicitly permitted for these models. CLAUDE.md's prohibition applies only to Customer and Vehicle.
- Files changed:
  - `backend/tests/catalog.test.ts` — added pre-clean block (7 lines) in beforeAll before first login request
- Test results:
  - First run: 128/128 tests pass
  - Second run (determinism): 128/128 tests pass
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)

## INC-03a — Customer & Vehicle Test Infrastructure Fix
- Status: completed
- Date: 2026-12-20
- Outcome: Test suite is now deterministic. Added undefined-ID guard in afterAll and cleared VINs on soft-deleted vehicles so the same VINs can be re-inserted on subsequent runs.
- Tests: 70/70 on first run, 70/70 on second consecutive run
- Notes:
  - Root cause: `Vehicle.vin` has a `@@unique` constraint that covers ALL rows (including soft-deleted). After run 1, soft-deleted vehicles still hold their VINs. Run 2 tries to INSERT the same VINs → P2002 unique-violation.
  - Fix attempted first: delete `test.db` in `beforeAll`. Rejected because test file execution order is non-deterministic (observed orders: customers→vehicles→auth and vehicles→auth→customers in consecutive runs). Whichever file runs second deletes the DB while the app's global Prisma singleton (opened by the first file) holds a stale file handle; the new DB is invisible to the app, causing 401 on all protected endpoints.
  - Actual fix: in `afterAll` of both files, loop over `validVehicleIds` and issue individual `vehicle.update` calls setting `vin: \`CUST-CLEANED-\${id}\`` / `\`VEH-CLEANED-\${id}\`` alongside `deletedAt`. Since record IDs (UUIDs) are unique, the cleanup VINs are unique. On the next run, the same original VINs can be inserted without constraint violation.
  - Also added `createdVehicleIds.filter((id): id is string => typeof id === 'string')` and equivalent for `createdCustomerIds` to guard against `undefined` entries pushed when a POST request fails during setup.
- Files changed:
  - `backend/tests/customers.test.ts` — afterAll: replaced `updateMany` for vehicles with per-ID `update` that sets `deletedAt` + unique cleanup `vin`; added undefined-ID filter for both ID arrays
  - `backend/tests/vehicles.test.ts` — afterAll: same changes
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)

## INC-05 — WorkOrder State Machine
- Status: completed
- Date: 2026-12-20
- Outcome: WorkOrderStateMachine and AuditLogService implemented; 30 new state machine tests all passing; all 158 backend tests pass on consecutive runs.
- Tests: 30 new state machine tests + 128 prior = 158 total (all passing on first and second consecutive run)
- Notes:
  1. `ON_HOLD → IN_PROGRESS` correctly identified as a valid FORWARD transition (it appears in `FORWARD_TRANSITIONS[ON_HOLD]`) even though `IN_PROGRESS` has a lower index in `STATUS_ORDER` than `ON_HOLD`. The rollback detection was fixed to use `isRollback = targetIdx < currentIdx && !isInForwardTable` so that any transition explicitly listed in the forward table is never treated as a rollback.
  2. `AuditLogService.record` uses `Prisma.TransactionClient` (from `@prisma/client`) as the `tx` parameter type, matching what `prisma.$transaction(async (tx) => ...)` supplies.
  3. Test infrastructure follows the established pattern: unique per-run employee emails (`sm-admin-${runId}@testexample.com`), `upsert` for employees, soft-delete for Customer/Vehicle in afterAll with VIN reset, hard-delete for WorkOrders/AuditLogs/Employees.
  4. `CANCEL_FORBIDDEN_FROM` check is applied before any backward/rollback detection, ensuring even ADMIN cannot cancel from IN_PROGRESS, ON_HOLD, READY, PAID, or CLOSED.
  5. The `reason` parameter doubles as `cancelReason` (stored on WorkOrder) when transitioning to CANCELLED.
- Files changed:
  - `backend/src/services/AuditLogService.ts` — new file: static `record(tx, workOrderId, actorId, action, fromValue?, toValue?, reason?)` method
  - `backend/src/services/WorkOrderStateMachine.ts` — new file: `WorkOrderStateMachineError`, `FORWARD_TRANSITIONS`, `CANCEL_FORBIDDEN_FROM`, `STATUS_ORDER`, `WorkOrderStateMachine.transition()`
  - `backend/tests/stateMachine.test.ts` — new file: 30 integration tests covering all branches
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result: 158/158 tests pass on first and second consecutive run

## INC-05 — Code Review Fix (Retry 2, 2026-12-20)
- Status: all blocking and minor issues resolved
- Issues fixed:
  1. MAJOR: Moved re-read and ALL guard evaluation INSIDE `prisma.$transaction(async (tx) => { ... })`. Previously guards ran on the caller-supplied `workOrder` object before the transaction began, allowing two concurrent calls to both pass guards with stale data. Fix: re-read using `tx.workOrder.findUniqueOrThrow({ where: { id: workOrderInput.id } })` as the first statement inside the transaction; all guard logic now uses the freshly-read `workOrder`.
  2. MAJOR: Added optimistic-lock check in the `update` where clause: `where: { id: workOrder.id, status: currentStatus }`. If the status was changed concurrently between the re-read and the update, Prisma throws P2025. This is caught and re-thrown as `WorkOrderStateMachineError('Concurrent transition detected', 409)`.
  3. MINOR: Changed non-admin rollback rejection status code from 400 to 403 (the missing-reason case stays 400).
- Files changed:
  - `backend/src/services/WorkOrderStateMachine.ts` — moved re-read + all guards inside transaction; added optimistic-lock `where: { status: currentStatus }`; added P2025 catch; changed non-admin rollback status code to 403; renamed outer parameter to `workOrderInput` for clarity.
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result: 158/158 tests pass on first and second consecutive run

## INC-06 — WorkOrder & LineItem API
- Status: completed
- Date: 2026-12-20
- Outcome: WorkOrder CRUD, status transitions, LineItem CRUD with TotalCalculator, MECHANIC ownership guard. 35 new tests pass on first and second consecutive run.
- Tests: 35 new work order tests + 164 prior = 199 total (all passing on first and second consecutive run)
- Notes:
  1. `TotalCalculator.recalculate(tx, workOrderId, actorId)` sums all LineItem.subtotal values inside the caller's transaction and writes an AMOUNT_CHANGE AuditLog entry if the total changed. No write if total is unchanged.
  2. `lineItemsRouter` uses `Router({ mergeParams: true })` and is mounted at `/:id/line-items` inside `workOrdersRouter`. index.ts only mounts `workOrdersRouter`.
  3. All line-item POST/PATCH/DELETE handlers wrap their DB mutations in `prisma.$transaction` to ensure TotalCalculator runs atomically with the mutation.
  4. Mechanic restriction: if `actor.role === 'MECHANIC'` and `workOrder.mechanicId !== actor.sub` → 403 `{ error: 'Not assigned to this work order' }`.
  5. The transition route (`POST /:id/transition`) is restricted to ADMIN/ADVISOR for INC-06. MECHANIC access will be added in INC-09 per the RBAC permission matrix.
  6. `WorkOrderStateMachine.transition()` is called only from the transition route; no status update logic lives in routes or controllers.
- Files changed:
  - `backend/src/services/TotalCalculator.ts` — new file: static `recalculate(tx, workOrderId, actorId)` method
  - `backend/src/routes/workOrders.ts` — new file: GET/POST list+create, GET/PATCH/POST(transition) by ID, mounts lineItemsRouter at /:id/line-items
  - `backend/src/routes/lineItems.ts` — new file: POST/PATCH/DELETE line items with mechanic ownership guard and TotalCalculator in transactions
  - `backend/src/index.ts` — added import and mount of workOrdersRouter at /api/work-orders
  - `backend/tests/workOrders.test.ts` — new file: 35 tests covering all 8 completion criteria
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result: 199/199 tests pass on first and second consecutive run

## INC-06 — Code Review Fix (Retry 2, 2026-12-20)
- Status: all 4 MAJOR blocking issues resolved
- Issues fixed:
  1. MAJOR (Fix 1 — SQLite timeouts): Created `backend/tests/globalSetup.ts` that runs `npx prisma migrate deploy` ONCE before all test files. Added `globalSetup: ['./tests/globalSetup.ts']` to `backend/vitest.config.ts`. Removed the `execSync migrate deploy` call and its now-unused `execSync`/`path` imports from all 6 test files: `auth.test.ts`, `catalog.test.ts`, `customers.test.ts`, `vehicles.test.ts`, `stateMachine.test.ts`, `workOrders.test.ts`. (Note: `workOrders.test.ts` already had `$disconnect()` in its `afterAll`.)
  2. MAJOR (Fix 2 — immutable status guard): Added `IMMUTABLE_STATUSES = ['PAID', 'CLOSED', 'CANCELLED']` check in all three line item handlers (POST, PATCH, DELETE) in `backend/src/routes/lineItems.ts` — after the mechanic restriction check and before any DB mutation. Returns 409 with descriptive error message.
  3. MAJOR (Fix 3 — FK validation): Added `service`, `part`, and `employee` existence checks in the POST handler of `backend/src/routes/lineItems.ts`. Returns 404 for unknown `serviceId`, `partId`, or `performerId`.
  4. MAJOR (Fix 4 — vehicleId / advisorId / mechanicId): In `backend/src/routes/workOrders.ts` POST handler: (4a) added `vehicle.findUnique` check returning 404 if not found or soft-deleted; (4b) removed `advisorId` from the zod schema and set `advisorId = req.user!.sub` from the JWT instead; (4c) added `employee.findUnique` check for `mechanicId` returning 404 if not found.
- Tests added (6 new, total 205):
  - `workOrders.test.ts` — `POST /api/work-orders — vehicleId and mechanicId validation`: 3 tests (non-existent vehicleId → 404, soft-deleted vehicleId → 404, non-existent mechanicId → 404)
  - `workOrders.test.ts` — `LineItem immutable status guard`: 3 tests (CLOSED → 409, PAID → 409, CANCELLED → 409)
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result (run 1): 205/205 tests pass
- Test result (run 2, determinism): 205/205 tests pass
- Files changed:
  - `backend/tests/globalSetup.ts` — new file: runs migrate once
  - `backend/vitest.config.ts` — added `globalSetup` entry
  - `backend/tests/workOrders.test.ts` — removed execSync migrate call; added 6 new validation tests
  - `backend/tests/auth.test.ts` — removed execSync migrate call
  - `backend/tests/catalog.test.ts` — removed execSync migrate call
  - `backend/tests/customers.test.ts` — removed execSync migrate call
  - `backend/tests/vehicles.test.ts` — removed execSync migrate call
  - `backend/tests/stateMachine.test.ts` — removed execSync migrate call
  - `backend/src/routes/lineItems.ts` — added IMMUTABLE_STATUSES guard in POST/PATCH/DELETE; added serviceId/partId/performerId FK validation in POST
  - `backend/src/routes/workOrders.ts` — removed advisorId from schema; added vehicleId soft-delete check; added mechanicId existence check; set advisorId from JWT

## INC-06 — Code Review Fix (Retry 3, 2026-12-20)
- Status: all MAJOR and MINOR blocking issues resolved
- Issues fixed:
  1. MAJOR (Fix 1 — mechanicId validation on PATCH): Added `prisma.employee.findUnique` check in the PATCH handler of `backend/src/routes/workOrders.ts`, after the work order existence check and before `prisma.workOrder.update`. Returns 404 `{ error: 'Mechanic not found' }` for unknown mechanicId values, preventing FK constraint violations.
  2. MAJOR (Fix 2 — query param validation on GET /): Added `getWorkOrdersQuerySchema` (zod schema with `z.nativeEnum(WorkOrderStatus)` for status and `refine` date guards for dateFrom/dateTo) at module level in `backend/src/routes/workOrders.ts`. The GET handler now calls `getWorkOrdersQuerySchema.safeParse(req.query)` and returns 400 `{ error: 'Validation error', details }` before attempting DB access.
  3. MINOR (MINOR-2 — IMMUTABLE_STATUSES extraction): Moved `const IMMUTABLE_STATUSES = ['PAID', 'CLOSED', 'CANCELLED']` to module level in `backend/src/routes/lineItems.ts` and removed the three duplicate inline declarations from within the POST, PATCH, and DELETE handlers.
- Tests added (3 new, total 208):
  - `workOrders.test.ts` — `PATCH /api/work-orders/:id — mechanicId validation`: 1 test (nonexistent mechanicId → 404)
  - `workOrders.test.ts` — `GET /api/work-orders — query param validation`: 2 tests (invalid status → 400, invalid dateFrom → 400)
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result (run 1): 208/208 tests pass
- Test result (run 2, determinism): 208/208 tests pass
- Files changed:
  - `backend/src/routes/workOrders.ts` — added `getWorkOrdersQuerySchema`; GET handler now validates query params before DB; PATCH handler validates mechanicId after WO existence check
  - `backend/src/routes/lineItems.ts` — moved IMMUTABLE_STATUSES to module level; removed 3 inline declarations
  - `backend/tests/workOrders.test.ts` — added 3 new tests for the two MAJOR fixes

## INC-05 — Code Review Fix (Retry 3, 2026-12-20)
- Status: all issues resolved; 100% branch coverage achieved
- Issues fixed:
  1. MAJOR (coverage): Installed `@vitest/coverage-v8@3.2.7` (matching vitest@3.2.7) and added `coverage: { provider: 'v8', include: ['src/services/WorkOrderStateMachine.ts'], thresholds: { branches: 100 } }` to `backend/vitest.config.ts`.
  2. MAJOR (coverage): Added try/catch around `tx.workOrder.findUniqueOrThrow` in `WorkOrderStateMachine.ts`. P2025 errors are now converted to `WorkOrderStateMachineError('Work order not found', 404)`. Non-P2025 errors re-throw.
  3. MAJOR (statusCode 403): Updated 3 non-admin rollback tests in `stateMachine.test.ts` from `rejects.toThrow()` pattern to `.catch(e => e)` with `expect(error.statusCode).toBe(403)` assertions.
  4. MAJOR (stale-snapshot): Added regression test verifying the state machine re-reads status from DB (not from the caller-supplied `workOrderInput`): a stale snapshot with `status: 'APPOINTMENT'` on a DB-side `IN_PROGRESS` work order correctly triggers "Cannot cancel from IN_PROGRESS" error.
  5. MAJOR (branch coverage — P2025 on update): Added mock-based test using `vi.spyOn(prisma, '$transaction')` to inject a P2025 error on `tx.workOrder.update`, verifying the concurrent-transition catch returns statusCode 409.
  6. MAJOR (branch coverage — non-P2025 re-throw from update): Added mock-based test verifying non-P2025 errors from `tx.workOrder.update` are re-thrown as-is.
  7. MAJOR (branch coverage — non-P2025 re-throw from findUniqueOrThrow): Added mock-based test verifying non-P2025 errors from `tx.workOrder.findUniqueOrThrow` are re-thrown as-is.
  8. MINOR (branch coverage — 'none' in error message): Added test for `CLOSED → CLOSED` transition which produces `validNextStates = []` and exercises the `|| 'none'` fallback in the error message template.
  9. FIX (test ordering): Mock-based tests (which spy on `prisma.$transaction`) must run AFTER all real-DB tests in the same file. PrismaLibSql adapter's `$transaction` method does not survive `mockRestore()` cleanly, causing TypeError in subsequent real-DB calls. Fixed by placing all real-DB tests (404 test, stale-snapshot test) before the `vi.spyOn` mock tests in the describe block.
- Files changed:
  - `backend/package.json` — added `@vitest/coverage-v8@3.2.7` to devDependencies
  - `backend/vitest.config.ts` — added `coverage` section with v8 provider, include filter, and 100% branch threshold
  - `backend/src/services/WorkOrderStateMachine.ts` — wrapped `findUniqueOrThrow` in try/catch; P2025 → 404 WorkOrderStateMachineError; non-P2025 re-thrown
  - `backend/tests/stateMachine.test.ts` — added `vi`, `Prisma` imports and `import prisma from '../src/prisma'`; updated 3 non-admin rollback tests with statusCode 403 assertion; added 6 new tests (404, stale-snapshot, 'none' message, 3 mock-based error handling tests); restructured test order (real-DB before mock)
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result (with coverage): 164/164 tests pass on first and second consecutive run; WorkOrderStateMachine.ts branch coverage 100%
- Test result (without coverage): 164/164 tests pass on third consecutive run

## INC-06a — WorkOrder Test Infrastructure Fix (determinism)
- Status: completed
- Date: 2026-12-20
- Outcome: Test suite is now fully deterministic across consecutive runs. 208/208 on first run and 208/208 on second consecutive run.
- Root causes found and fixed:
  1. `globalSetup.ts` did not delete `test.db` before running `migrate deploy`. On consecutive runs, leftover data from the previous run persisted (catalog employees' work orders with FKs, etc.), causing FK constraint violations in `afterAll` cleanup. Additionally, globalSetup was running migrations against `dev.db` (not `test.db`) because `DATABASE_URL` env var is NOT injected by Vitest's `env` config into `globalSetup` — only into test workers. Fix: delete `test.db` (and `-journal`, `-wal`, `-shm` variants) before migration, and explicitly pass `DATABASE_URL: 'file:./prisma/test.db'` to the `execSync` environment.
  2. `catalog.test.ts` `afterAll` attempted to delete catalog employees before cleaning up work orders (created by guard-test `beforeEach`) that referenced those employees as `advisorId`. The `AuditLog.actorId` FK (RESTRICT) also made employees hard to delete if any audit logs pointed to them. Fix: added defensive cleanup block before `employee.deleteMany` that finds all work orders with `advisorId` or `mechanicId` in catalog employee IDs, deletes their line items and audit logs first, then deletes the work orders, then also deletes any line items with `performerId` in catalog employee IDs.
- Files changed:
  - `backend/tests/globalSetup.ts` — delete test.db files before migration; explicitly set `DATABASE_URL=file:./prisma/test.db` in execSync env
  - `backend/tests/catalog.test.ts` — added defensive cleanup block in `afterAll` before `employee.deleteMany`: looks up catalog employee IDs, removes dangling work orders (line items + audit logs first), removes line items with `performerId` referencing catalog employees
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result (run 1): 208/208 tests pass
- Test result (run 2, determinism): 208/208 tests pass

## INC-06a — Retry 2: Absolute path fix for SQLITE_READONLY race condition (2026-12-20)
- Status: completed
- Date: 2026-12-20
- Root cause: `'file:./prisma/test.db'` is a RELATIVE path. When passed to `execSync('npx prisma migrate deploy', { cwd: backendDir })`, the spawned process resolves it relative to its own cwd (backend/). But when the `@libsql/client` / Prisma adapter in test workers resolves the same relative DATABASE_URL, the cwd of the vitest worker process can differ from backend/. This creates a first-run race: on the very first run, the DB may not exist at the path the worker resolves, producing SQLITE_READONLY errors on an empty 0-byte file. Second run passes because the file already exists from the previous run.
- Fix:
  1. `backend/tests/globalSetup.ts` — changed `DATABASE_URL` passed to `execSync` from the relative `'file:./prisma/test.db'` to the absolute `\`file:${testDbPath}\`` (where `testDbPath = path.resolve(__dirname, '../prisma/test.db')`). Also added a post-migration size check that throws if the DB file is 0 bytes.
  2. `backend/vitest.config.ts` — imported `path`; computed `testDbPath = path.resolve(process.cwd(), 'prisma/test.db')` (absolute); changed `DATABASE_URL` env from `'file:./prisma/test.db'` to `\`file:${testDbPath}\``.
- Files changed:
  - `backend/tests/globalSetup.ts` — absolute DATABASE_URL in execSync env; added 0-byte size assertion after migration
  - `backend/vitest.config.ts` — imported `path`; absolute DATABASE_URL using `process.cwd()`
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result (run 1): 208/208 tests pass
- Test result (run 2): 208/208 tests pass
- Test result (run 3, determinism confirmed): 208/208 tests pass

## INC-07 — Payment API
- Status: completed
- Date: 2026-12-20
- Outcome: Payment recording and listing endpoints implemented; zero-balance PAID transition guard verified end-to-end. 15 new tests pass on first and second consecutive run.
- Tests: 15 new payment tests + 208 prior = 223 total (all passing on both runs)
- Notes:
  1. `paymentsRouter` mounted separately at `/api/work-orders` in `index.ts` (after `workOrdersRouter`). The router handles `/:id/payments` paths — no route overlap since `workOrdersRouter`'s `GET /:id` only matches a single path segment.
  2. All DB mutations in `POST /:id/payments` are wrapped in a single `prisma.$transaction` per CLAUDE.md: paidAmount update + Payment create + AuditLog write are atomic.
  3. `PaymentError` class (local to payments.ts) is thrown inside the transaction; caught in the outer try/catch to map 404/400 HTTP codes cleanly.
  4. Overpayment guard: `newPaid > workOrder.totalAmount` → 400 `{ error: 'Payment would exceed total amount' }`.
  5. AuditLog action is `'AMOUNT_CHANGE'`, consistent with TotalCalculator convention from INC-06.
  6. PAID transition guard tests use work orders created directly in READY status via testPrisma with specific totalAmount/paidAmount values; the state machine re-reads from DB inside its own transaction, so the values are authoritative.
  7. afterAll cleanup order: payments → audit logs → line items → work orders → soft-delete vehicle (with VIN rename) → soft-delete customer → hard-delete employees. This order respects all FK constraints.
- Files changed:
  - `backend/src/routes/payments.ts` — new file: POST and GET handlers for `/:id/payments`
  - `backend/src/index.ts` — imported paymentsRouter; mounted at `/api/work-orders`
  - `backend/tests/payments.test.ts` — new file: 15 tests covering all 8 completion criteria scenarios
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result (run 1): 223/223 tests pass
- Test result (run 2, determinism): 223/223 tests pass

## INC-06a — Retry 3: PID-based unique DB per test invocation (2026-12-20)
- Status: completed
- Date: 2026-12-20
- Root cause: Parallel test invocations (two simultaneous `npm test` processes) both resolve the same `test.db` absolute path. One process deletes and recreates the file while the other is mid-run, causing SQLITE_READONLY_DBMOVED and "no such table" errors.
- Fix: Include `process.pid` in the DB filename so each `npm test` invocation creates its own isolated database file. Both `vitest.config.ts` (which computes the env var) and `globalSetup.ts` (which creates the DB) run in the same main vitest process, so `process.pid` is identical in both — they always reference the same file for a given invocation.
  1. `backend/vitest.config.ts` — changed `testDbPath` from `prisma/test.db` to `prisma/test-${process.pid}.db`.
  2. `backend/tests/globalSetup.ts` — rewrote to use `prisma/test-${process.pid}.db`; added cleanup of test DB files older than 1 hour (to prevent accumulation); kept the per-run delete before migration and the 0-byte size assertion after.
- Files changed:
  - `backend/vitest.config.ts` — changed testDbPath to include process.pid
  - `backend/tests/globalSetup.ts` — full rewrite: PID-based DB path, hourly cleanup of stale test-*.db files, delete current run's DB before migration, size assertion
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Sequential test results:
  - Run 1: 208/208 tests pass
  - Run 2: 208/208 tests pass
  - Run 3: 208/208 tests pass
- Parallel test results (two simultaneous `npm test` invocations):
  - Process A: 208/208 tests pass
  - Process B: 208/208 tests pass
  - Both ran concurrently without any conflicts

## INC-07 — Payment API (Retry 2: Float arithmetic fix, 2026-12-20)
- Status: completed (all MAJOR code-review issues resolved)
- Date: 2026-12-20
- Issues fixed:
  1. MAJOR (payments.ts — float arithmetic): Replaced raw `oldPaid + amount` with cent-based arithmetic. Computed `totalCents`, `oldPaidCents`, `amountCents` as `Math.round(x * 100)`, compared `newPaidCents > totalCents`, then set `newPaid = newPaidCents / 100`. Eliminates IEEE 754 false failures like `0.1 + 0.2 = 0.30000000000000004`.
  2. MAJOR (WorkOrderStateMachine.ts — PAID guard): Replaced `balance !== 0` float comparison with `balanceCents !== 0` where `balanceCents = Math.round(totalAmount * 100) - Math.round(paidAmount * 100)`. Prevents float residue from blocking a legitimately-zero balance.
  3. NEW TEST (payments.test.ts): Added "handles floating-point amounts correctly (0.1 + 0.2 = 0.3)" regression test. Records two payments (0.1 + 0.2) on a totalAmount=0.3 work order; asserts neither payment returns 400 and the PAID transition succeeds.
- Files changed:
  - `backend/src/routes/payments.ts` — overpayment guard now uses cent-based math
  - `backend/src/services/WorkOrderStateMachine.ts` — PAID guard now uses cent-based math
  - `backend/tests/payments.test.ts` — added 1 new floating-point regression test (total 16 payment tests)
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result (run 1): 224/224 tests pass
- Test result (run 2, determinism): 224/224 tests pass

## INC-07 — Payment API (Retry 3: Optimistic lock for concurrent payment race, 2026-12-20)
- Status: completed (MAJOR code-review issue resolved)
- Date: 2026-12-20
- Issue fixed:
  1. MAJOR (payments.ts — concurrent payment race): Replaced `tx.workOrder.update` with `tx.workOrder.updateMany({ where: { id: workOrderId, paidAmount: oldPaid } })`. If `updateResult.count === 0`, throws `PaymentError(409, 'Concurrent payment detected, please retry')`. After the conditional update, re-reads the work order with `tx.workOrder.findUniqueOrThrow` so the response always reflects the authoritative DB state. Added TODO comment explaining why true concurrency tests aren't feasible under SQLite (single-writer).
- Tests added (1 new describe block with 1 new test, total 17 payment tests, 225 total):
  - `payments.test.ts` — `Optimistic lock — concurrent payment detection` describe block with comments explaining SQLite single-writer limitation and a TODO for PostgreSQL migration. Added 1 test: "successive payments each succeed independently (guard does not interfere)" verifying the happy path remains unaffected by the optimistic lock.
- Files changed:
  - `backend/src/routes/payments.ts` — replaced `workOrder.update` with `workOrder.updateMany` + count check; added `findUniqueOrThrow` re-read; added TODO comment
  - `backend/tests/payments.test.ts` — added `Optimistic lock` describe block with 1 test
- Build result: `npm --prefix backend run build` exits 0 (no TypeScript errors)
- Test result (run 1): 225/225 tests pass
- Test result (run 2, determinism): 225/225 tests pass
