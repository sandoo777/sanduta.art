import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MachinesNavigation } from '@/app/admin/machines/_components/MachinesNavigation';

const navigationState = vi.hoisted(() => ({ pathname: '/admin/machines' }));

vi.mock('next/navigation', () => ({
  usePathname: () => navigationState.pathname,
}));

describe('EQP-025A.1 machines internal navigation', () => {
  beforeEach(() => {
    navigationState.pathname = '/admin/machines';
  });

  it('marks Utilaje active on the machines URL', () => {
    render(<MachinesNavigation />);

    expect(screen.getByRole('link', { name: 'Utilaje' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Biblioteca de tipuri' })).not.toHaveAttribute('aria-current');
  });

  it('marks Biblioteca de tipuri active on the catalog URL and refreshes consistently', () => {
    navigationState.pathname = '/admin/machines/catalog';
    render(<MachinesNavigation />);

    expect(screen.getByRole('link', { name: 'Biblioteca de tipuri' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Utilaje' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Utilaje' })).toHaveAttribute('href', '/admin/machines');
    expect(screen.getByRole('link', { name: 'Biblioteca de tipuri' })).toHaveAttribute('href', '/admin/machines/catalog');
  });
});
