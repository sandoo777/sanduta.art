import React from 'react';
import { describe, it, expect } from 'vitest';
import { MachineForm } from '@/app/admin/machines/_components/MachineForm';

describe('source string', () => {
  it('prints component source', () => {
    const src = String(MachineForm);
    console.log('HAS PRICE LABEL', src.includes('2.40 MDL/kWh'));
    console.log('HAS PRICE VAR', src.includes('electricityPriceLabel'));
    console.log('HAS TARIF', src.includes('Tarif electric'));
    console.log(src.slice(src.indexOf('electricityPriceLabel') - 200, src.indexOf('electricityPriceLabel') + 400));
    expect(true).toBe(true);
  });
});
