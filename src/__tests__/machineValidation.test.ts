import { describe, expect, it } from 'vitest';
import { validateMachinePayload } from '@/modules/machines/validation';

describe('machine validation', () => {
  it('allows empty compatible material lists for machine creation', () => {
    expect(
      validateMachinePayload({
        equipmentType: 'DIGITAL_COLOR',
        compatibleMaterialIds: [],
        costClickColor: 0.1,
      })
    ).toBeNull();
  });

  it('allows digital equipment without legacy cost-per-click values', () => {
    expect(
      validateMachinePayload({
        equipmentType: 'DIGITAL_COLOR',
        compatibleMaterialIds: [],
        costClickColor: null,
        costClickBW: null,
      })
    ).toBeNull();
  });

  it('normalizes legacy digital and hourly values through the shared validator', () => {
    expect(validateMachinePayload({ equipmentType: 'DIGITAL', costClickColor: null, costClickBW: null })).toBeNull();
    expect(validateMachinePayload({ equipmentType: 'HOURLY', costPerHour: 50 })).toBeNull();
  });

  it('requires speed for UV equipment', () => {
    expect(validateMachinePayload({ equipmentType: 'UV' })).toBe('Câmpul "Viteză (m²/h)" este obligatoriu pentru echipamente Large Format / UV / DTF / Sublimation');
  });
});
