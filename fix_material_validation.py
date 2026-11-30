from pathlib import Path

path = Path('src/lib/validations/admin.ts')
text = path.read_text(encoding='utf-8')

old_block = """const materialPriceBreakRowSchema = z.object({
  qtyMin: z.string().min(1, 'Cantitatea minimă este obligatorie').refine((val) => Number.isFinite(Number(val)) && Number(val) >= 0, {
    message: 'Cantitatea minimă trebuie să fie un număr valid',
  }),
  qtyMax: z.string().min(1, 'Cantitatea maximă este obligatorie').refine((val) => Number.isFinite(Number(val)) && Number(val) >= 0, {
    message: 'Cantitatea maximă trebuie să fie un număr valid',
  }),
  price: z.string().min(1, 'Prețul este obligatoriu').refine((val) => Number.isFinite(Number(val)) && Number(val) >= 0, {
    message: 'Prețul trebuie să fie un număr valid',
  }),
  discount: z.string().optional().or(z.literal('')).refine((val) => val === '' || (Number.isFinite(Number(val)) && Number(val) >= 0 && Number(val) <= 100), {
    message: 'Reducerea trebuie să fie între 0 și 100',
  }),
}).superRefine((row, ctx) => {
  const qtyMin = Number(row.qtyMin);
  const qtyMax = Number(row.qtyMax);

  if (Number.isFinite(qtyMin) && Number.isFinite(qtyMax) && qtyMax < qtyMin) {
    ctx.addIssue({
      code: 'custom',
      message: 'Cantitatea maximă trebuie să fie mai mare sau egală cu minimul',
      path: ['qtyMax'],
    });
  }
});"""

new_block = """const materialPriceBreakRowSchema = z.object({
  qtyMin: z.string().min(1, 'Cantitatea minimă este obligatorie').refine((val) => Number.isFinite(Number(val)) && Number(val) >= 0, {
    message: 'Cantitatea minimă trebuie să fie un număr valid',
  }),
  qtyMax: z.string().optional().or(z.literal('')).refine((val) => val === '' || (Number.isFinite(Number(val)) && Number(val) >= 0), {
    message: 'Cantitatea maximă trebuie să fie un număr valid',
  }),
  price: z.string().min(1, 'Prețul este obligatoriu').refine((val) => Number.isFinite(Number(val)) && Number(val) >= 0, {
    message: 'Prețul trebuie să fie un număr valid',
  }),
  discount: z.string().optional().or(z.literal('')).refine((val) => val === '' || (Number.isFinite(Number(val)) && Number(val) >= 0 && Number(val) <= 100), {
    message: 'Reducerea trebuie să fie între 0 și 100',
  }),
}).superRefine((row, ctx) => {
  const qtyMin = Number(row.qtyMin);
  const qtyMaxValue = row.qtyMax === '' ? null : Number(row.qtyMax);

  if (Number.isFinite(qtyMin) && qtyMaxValue !== null && Number.isFinite(qtyMaxValue) && qtyMaxValue < qtyMin) {
    ctx.addIssue({
      code: 'custom',
      message: 'Cantitatea maximă trebuie să fie mai mare sau egală cu minimul',
      path: ['qtyMax'],
    });
  }
});"""

old_range = """  sortedRows.forEach((row, sortedIndex) => {
    const isOpenEnded = row.qtyMax === null;
    const isLastInSortedSequence = sortedIndex === sortedRows.length - 1;

    if (isOpenEnded && !isLastInSortedSequence) {
      ctx.addIssue({
        code: 'custom',
        message: 'Ultimul rând deschis trebuie să fie ultimul din listă',
        path: ['priceBreaks', row.index, 'qtyMax'],
      });
    }

    const nextRow = sortedRows[sortedIndex + 1];
    if (!nextRow || row.qtyMax === null) {
      return;
    }

    if (nextRow.qtyMin <= row.qtyMax) {
      ctx.addIssue({
        code: 'custom',
        message: 'Intervalele de preț se suprapun; ajustați limitele',
        path: ['priceBreaks', nextRow.index, 'qtyMin'],
      });
    }

    if (nextRow.qtyMin > (row.qtyMax ?? 0) + 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Există un gol între intervale; aliniați cantitățile consecutive',
        path: ['priceBreaks', nextRow.index, 'qtyMin'],
      });
    }
  });"""

new_range = """  sortedRows.forEach((row, sortedIndex) => {
    const isOpenEnded = row.qtyMax === null;
    const isLastInSortedSequence = sortedIndex === sortedRows.length - 1;

    if (isOpenEnded && !isLastInSortedSequence) {
      ctx.addIssue({
        code: 'custom',
        message: 'Ultimul rând deschis trebuie să fie ultimul din listă',
        path: ['priceBreaks', row.index, 'qtyMax'],
      });
    }

    const nextRow = sortedRows[sortedIndex + 1];
    if (!nextRow) {
      return;
    }

    if (row.qtyMax !== null && nextRow.qtyMin <= row.qtyMax) {
      ctx.addIssue({
        code: 'custom',
        message: 'Intervalele de preț se suprapun; ajustați limitele',
        path: ['priceBreaks', nextRow.index, 'qtyMin'],
      });
    }

    if (row.qtyMax !== null && nextRow.qtyMin > row.qtyMax + 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Există un gol între intervale; aliniați cantitățile consecutive',
        path: ['priceBreaks', nextRow.index, 'qtyMin'],
      });
    }
  });"""

if old_block not in text:
    raise SystemExit('old_block not found in admin.ts')

text = text.replace(old_block, new_block)
if old_range in text:
    text = text.replace(old_range, new_range)

path.write_text(text, encoding='utf-8')
print('patched admin.ts')
