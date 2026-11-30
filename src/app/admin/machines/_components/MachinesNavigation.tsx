'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function MachinesNavigation() {
  const pathname = usePathname();
  const isCatalog = pathname?.startsWith('/admin/machines/catalog');

  const tabClass = (active: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
      active
        ? 'bg-blue-600 text-white'
        : 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
    }`;

  return (
    <nav className="flex flex-wrap gap-2" aria-label="Navigare Echipamente">
      <Link
        href="/admin/machines"
        className={tabClass(!isCatalog)}
        aria-current={!isCatalog ? 'page' : undefined}
      >
        Utilaje
      </Link>
      <Link
        href="/admin/machines/catalog"
        className={tabClass(isCatalog)}
        aria-current={isCatalog ? 'page' : undefined}
      >
        Biblioteca de tipuri
      </Link>
    </nav>
  );
}
