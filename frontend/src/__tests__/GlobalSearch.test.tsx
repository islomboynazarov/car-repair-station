import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import GlobalSearch from '../components/GlobalSearch';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    search: vi.fn().mockResolvedValue({ customers: [], vehicles: [] }),
  },
  ApiError: class ApiError extends Error {
    public status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
}));

describe('GlobalSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('renders an input', () => {
    render(
      <MemoryRouter>
        <GlobalSearch />
      </MemoryRouter>
    );
    expect(screen.getByRole('textbox')).toBeDefined();
  });

  it('calls api.search after typing 3+ characters with debounce', async () => {
    const user = userEvent.setup({
      advanceTimers: (delay) => vi.advanceTimersByTime(delay),
    });

    render(
      <MemoryRouter>
        <GlobalSearch />
      </MemoryRouter>
    );

    const input = screen.getByRole('textbox');
    await user.type(input, 'abc');

    // Fire the 300ms debounce timer
    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    expect(api.search).toHaveBeenCalledWith('abc');
  });

  it('does not call api.search for fewer than 3 characters', async () => {
    const user = userEvent.setup({
      advanceTimers: (delay) => vi.advanceTimersByTime(delay),
    });

    render(
      <MemoryRouter>
        <GlobalSearch />
      </MemoryRouter>
    );

    const input = screen.getByRole('textbox');
    await user.type(input, 'ab');

    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    expect(api.search).not.toHaveBeenCalled();
  });

  it('clears results when input is cleared', async () => {
    const user = userEvent.setup({
      advanceTimers: (delay) => vi.advanceTimersByTime(delay),
    });

    render(
      <MemoryRouter>
        <GlobalSearch />
      </MemoryRouter>
    );

    const input = screen.getByRole('textbox');
    await user.type(input, 'abc');
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(api.search).toHaveBeenCalledTimes(1);

    await user.clear(input);
    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    // api.search should not have been called again after clearing
    expect(api.search).toHaveBeenCalledTimes(1);
  });
});
