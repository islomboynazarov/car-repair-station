---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/tests/**/*"
---
# Testing Rules
- Test both happy paths and negative/boundary cases (unauthorized roles, invalid state skips, unpaid `Paid` transition, soft-deleted record filtering).
- Use an isolated test database or transaction rollback so tests never pollute `dev.db` or depend on execution order.
- Keep tests deterministic without relying on external network calls or real wall-clock sleeps.
