import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useMachines } from '@/modules/machines/useMachines';

describe('useMachines', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('returns an empty list and redirects when the machine list request is unauthorized', async () => {
    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign: assignSpy },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Unauthorized' }),
      })
    );

    const { result } = renderHook(() => useMachines());

    await expect(result.current.getMachines()).resolves.toEqual([]);
    expect(assignSpy).toHaveBeenCalledWith('/login');
  });

  it('redirects to the unauthorized page for forbidden machine requests', async () => {
    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign: assignSpy },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ error: 'Forbidden: Insufficient permissions' }),
      })
    );

    const { result } = renderHook(() => useMachines());

    await expect(result.current.getMachines()).resolves.toEqual([]);
    expect(assignSpy).toHaveBeenCalledWith('/unauthorized');
  });

  it('fetches machine details by id from the dedicated endpoint', async () => {
    const machine = { id: 'machine-1', name: 'Ricoh Pro C5200' };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => machine,
    });

    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useMachines());

    await expect(result.current.getMachineById('machine-1')).resolves.toEqual(machine);
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/machines/machine-1', {
      credentials: 'include',
    });
  });

  it('redirects to login when machine details endpoint returns unauthorized', async () => {
    const assignSpy = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, assign: assignSpy },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Unauthorized' }),
      })
    );

    const { result } = renderHook(() => useMachines());

    await expect(result.current.getMachineById('machine-1')).rejects.toThrow('Unauthorized');
    expect(assignSpy).toHaveBeenCalledWith('/login');
  });
});
