---
paths:
  - "backend/src/**/*.ts"
  - "!backend/src/**/*.test.ts"
---
# Backend TypeScript & API Rules
- Validate all incoming request bodies, query params, and route IDs before calling services.
- Enforce RBAC (`ADMIN`, `ADVISOR`, `MECHANIC`, `CUSTOMER`) via middleware; restrict `MECHANIC` updates to assigned work orders only.
- Recalculate `WorkOrder.totalAmount` from `LineItem` subtotals (`quantity * unitPrice`) inside a database transaction whenever line items change.
- Return consistent JSON error payloads (`{ error: string, details?: unknown }`) with proper HTTP status codes (`400`, `401`, `403`, `404`, `409`).
