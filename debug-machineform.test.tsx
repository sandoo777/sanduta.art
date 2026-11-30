import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { MachineForm } from './src/app/admin/machines/_components/MachineForm';

describe('debug machineform', () => {
  it('logs dom', async () => {
    render(
      <MachineForm
        machine={{
          id: 'm1',
          name: 'Digital printer',
          type: 'Digital Color',
          equipmentType: 'DIGITAL_COLOR' as any,
          status: 'AVAILABLE',
          active: true,
          description: '',
          notes: '',
          compatibleMaterialIds: [],
          consumables: [],
          maintenanceHistory: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        }}
        onSubmit={async () => {}}
        onClose={() => {}}
      />
    );
    console.log('INITIAL', document.body.innerHTML);
    fireEvent.click(screen.getByRole('button', { name: /Technical Parameters/i }));
    console.log('AFTER CLICK', document.body.innerHTML);
    expect(true).toBe(true);
  });
});
