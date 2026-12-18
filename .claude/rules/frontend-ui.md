---
paths:
  - "frontend/src/**/*.ts"
  - "frontend/src/**/*.tsx"
---
# Frontend React & UI Rules
- Keep API calls centralized in typed client modules under `frontend/src/api/` rather than calling `fetch` directly inside UI components.
- Handle loading, empty, and API error states visibly in every view.
- Disable invalid state transition buttons in the UI based on current status and user role (while still relying on backend guards as the source of truth).
