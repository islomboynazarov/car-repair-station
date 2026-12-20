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
