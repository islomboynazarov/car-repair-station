import { vi } from 'vitest';

// @testing-library/react's asyncWrapper creates setTimeout(resolve, 0) to drain
// microtasks after user events. With Vitest fake timers that setTimeout is never
// fired unless the fake clock is advanced. The asyncWrapper detects fake timers
// via `typeof jest !== 'undefined'` and calls `jest.advanceTimersByTime(0)`.
// Since Vitest exposes `vi` (not `jest`), we alias `jest` → `vi` so the
// detection works and the drain timer is advanced automatically.
(globalThis as unknown as Record<string, unknown>).jest = {
  advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms),
};
