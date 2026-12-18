---
paths:
  - "backend/prisma/**/*"
  - "**/package.json"
  - "**/tsconfig*.json"
---
# Configuration & Database Schema Rules
- Maintain explicit database indexes on `Vehicle.vin`, `Vehicle.licensePlate`, and `Customer.phone`.
- Do not commit `.env`, `*.db`, or `*.db-journal` files; keep `.env.example` updated when adding environment variables.
- Keep TypeScript `strict: true` enabled across both backend and frontend.
