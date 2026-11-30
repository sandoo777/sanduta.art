import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it } from 'vitest';
import { MachineForm } from '@/app/admin/machines/_components/MachineForm';

describe('debug2', () => {
  it('checks exact q', async () => {
    render(
      <MachineForm
        machine={{
          id: 'machine-maintenance-focus',
          name: 'Digital printer',
          type: 'Digital Color',
          equipmentType: 'DIGITAL_COLOR',
          status: 'AVAILABLE',
          active: true,
          description: '',
          notes: '',
          compatibleMaterialIds: [],
          consumables: [],
          maintenanceHistory: [],
          purchaseCostMdl: 200000,
          expectedLifetimePages: 400000,
          energyConsumptionKw: 2.5,
          electricityCostPerKwh: 2.4,
          speedPpm: 80,
          maintenanceComponents: [{ name: 'Drum', cost: 2400, expectedLifetimePages: 120000 }],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }}
        onSubmit={async () => {}}
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Technical Parameters$/i }));
    const found = screen.queryByText(/2\.40 MDL\/kWh/i);
    console.log('FOUND', !!found, found?.textContent);
    console.log('DOC HAS', document.body.textContent.includes('2.40 MDL/kWh'));
    console.log(document.body.innerHTML);
  });
});
