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
