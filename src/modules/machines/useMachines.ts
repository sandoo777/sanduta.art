'use client';

import { useState, useCallback } from 'react';
import { toast } from 'sonner';
import type { Machine, CreateMachineInput, UpdateMachineInput } from './types';

// Pure utility functions at module level — stable references, no re-creation on render
export function searchMachines(machines: Machine[], searchTerm: string): Machine[] {
  if (!searchTerm.trim()) return machines;
  const term = searchTerm.toLowerCase();
  return machines.filter(
    (m) =>
      m.name.toLowerCase().includes(term) ||
      m.type.toLowerCase().includes(term) ||
      m.description?.toLowerCase().includes(term)
  );
}

export function filterMachines(
  machines: Machine[],
  filters: { type?: string; status?: string; activeOnly?: boolean }
): Machine[] {
  let filtered = [...machines];
  if (filters.type && filters.type !== 'all') {
    filtered = filtered.filter((m) => m.type === filters.type);
  }
  if (filters.status && filters.status !== 'all') {
    filtered = filtered.filter((m) => m.status === filters.status);
  }
  if (filters.activeOnly) {
    filtered = filtered.filter((m) => m.active);
  }
  return filtered;
}

function extractApiErrorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;

  const record = payload as Record<string, unknown>;
  if (typeof record.error === 'string' && record.error.trim()) {
    return record.error.trim();
  }
  if (typeof record.message === 'string' && record.message.trim()) {
    return record.message.trim();
  }
  if (Array.isArray(record.errors) && record.errors.length > 0) {
    const first = record.errors[0];
    if (first && typeof first === 'object') {
      const message = (first as { message?: unknown }).message;
      if (typeof message === 'string' && message.trim()) {
        return message.trim();
      }
    }
  }
  return null;
}

export function useMachines() {
  const [loading, setLoading] = useState(false);

  const redirectForAuthFailure = useCallback((status: number) => {
    if (typeof window === 'undefined') return;

    if (status === 403) {
      window.location.assign('/unauthorized');
      return;
    }

    window.location.assign('/login');
  }, []);

  const getMachines = useCallback(async (): Promise<Machine[]> => {
    try {
      const response = await fetch('/api/admin/machines', {
        credentials: 'include',
      });

      if (response.status === 401 || response.status === 403) {
        redirectForAuthFailure(response.status);
        return [];
      }

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const message = extractApiErrorMessage(payload) ?? 'Failed to fetch machines';
        throw new Error(message);
      }

      return await response.json();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Eroare la încărcarea echipamentelor';
      const isAuthError = /unauthorized|forbidden/i.test(message);

      if (isAuthError) {
        redirectForAuthFailure(/forbidden/i.test(message) ? 403 : 401);
        return [];
      }

      toast.error(message);
      throw err;
    }
  }, [redirectForAuthFailure]);

  const getMachineById = useCallback(async (id: string): Promise<Machine> => {
    try {
      const response = await fetch(`/api/admin/machines/${id}`, {
        credentials: 'include',
      });

      if (response.status === 401 || response.status === 403) {
        redirectForAuthFailure(response.status);
        throw new Error('Unauthorized');
      }

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const message = extractApiErrorMessage(payload) ?? 'Failed to fetch machine details';
        throw new Error(message);
      }

      return await response.json();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Eroare la încărcarea detaliilor echipamentului';
      const isAuthError = /unauthorized|forbidden/i.test(message);

      if (isAuthError) {
        throw err;
      }

      toast.error(message);
      throw err;
    }
  }, [redirectForAuthFailure]);

  const createMachine = useCallback(async (data: CreateMachineInput): Promise<Machine> => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/machines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        credentials: 'include',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const message = extractApiErrorMessage(payload) ?? 'Failed to create machine';
        throw new Error(message);
      }
      const machine = await response.json();
      toast.success('Echipament creat cu succes!');
      return machine;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Eroare la creare');
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const updateMachine = useCallback(async (id: string, data: UpdateMachineInput): Promise<Machine> => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/machines/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        credentials: 'include',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const message = extractApiErrorMessage(payload) ?? 'Failed to update machine';
        throw new Error(message);
      }
      const machine = await response.json();
      toast.success('Echipament actualizat cu succes!');
      return machine;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Eroare la actualizare');
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const deleteMachine = useCallback(async (id: string): Promise<void> => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/machines/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const message = extractApiErrorMessage(payload) ?? 'Failed to delete machine';
        throw new Error(message);
      }
      toast.success('Echipament șters cu succes!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Eroare la ștergere');
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  return { loading, getMachines, getMachineById, createMachine, updateMachine, deleteMachine };
}
