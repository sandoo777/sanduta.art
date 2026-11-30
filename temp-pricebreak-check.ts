import { materialFormSchema } from './src/lib/validations/admin';

const cases = [
  { name: 'accepts final open-ended tier', input: [
    { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
    { qtyMin: '5000', qtyMax: '', price: '85', discount: '15' },
  ], expected: true },
  { name: 'rejects intermediate tier without qtyMax', input: [
    { qtyMin: '2500', qtyMax: '', price: '90', discount: '10' },
    { qtyMin: '5000', qtyMax: '9999', price: '85', discount: '15' },
  ], expected: false },
  { name: 'rejects overlapping intervals', input: [
    { qtyMin: '2500', qtyMax: '5000', price: '90', discount: '10' },
    { qtyMin: '4000', qtyMax: '7000', price: '85', discount: '15' },
  ], expected: false },
  { name: 'rejects interval gaps', input: [
    { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
    { qtyMin: '5500', qtyMax: '8000', price: '85', discount: '15' },
  ], expected: false },
  { name: 'accepts consecutive intervals', input: [
    { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
    { qtyMin: '5000', qtyMax: '8000', price: '85', discount: '15' },
  ], expected: true },
  { name: 'accepts single valid tier', input: [
    { qtyMin: '2500', qtyMax: '9999', price: '90', discount: '10' },
  ], expected: true },
  { name: 'rejects open-ended final tier followed by another tier', input: [
    { qtyMin: '2500', qtyMax: '4999', price: '90', discount: '10' },
    { qtyMin: '5000', qtyMax: '', price: '85', discount: '15' },
    { qtyMin: '6000', qtyMax: '7000', price: '80', discount: '20' },
  ], expected: false },
];

const base = {
  name: 'Test Material',
  categoryId: 'cat-1',
  consumptionType: 'AREA_BASED',
  active: true,
  unit: 'unit',
  stock: '100',
  minStock: '10',
  salePriceMode: 'amount',
  compatibleMethods: [],
  compatibleEquipment: [],
  priceBreaks: [] as any,
} as any;

let passed = 0;
for (const testCase of cases) {
  const result = materialFormSchema.safeParse({ ...base, priceBreaks: testCase.input });
  const ok = result.success === testCase.expected;
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${testCase.name} | success=${result.success}`);
  if (ok) passed++;
}
console.log(`SUMMARY: ${passed}/${cases.length} cases passed`);
