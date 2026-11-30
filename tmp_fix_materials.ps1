$files = @(
  @{
    Path = 'E:\sanduta.art\src\lib\validations\admin.ts';
    Old = @'
const materialPriceBreakRowSchema = z.object({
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
});
'@;
    New = @'
const materialPriceBreakRowSchema = z.object({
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
});
'@;
  },
  @{
    Path = 'E:\sanduta.art\src\modules\materials\server.ts';
    Old = @'
    finishType: material.finishType ?? null,
    packagingLabel: material.packagingLabel ?? null,
    packagingQty: material.packagingQty ?? null,
    priceBreaks: Array.isArray(material.priceBreaks) ? material.priceBreaks : [],
  };
}'@;
    New = @'
    finishType: material.finishType ?? null,
    packagingLabel: material.packagingLabel ?? null,
    packagingQty: material.packagingQty ?? null,
    properties: material.properties ?? null,
    priceBreaks: Array.isArray(material.priceBreaks) ? material.priceBreaks : [],
  };
}'@;
  }
)

foreach ($entry in $files) {
  $path = $entry.Path
  $content = Get-Content -Path $path -Raw
  if ($content.Contains($entry.Old)) {
    $content = $content.Replace($entry.Old, $entry.New)
    Set-Content -Path $path -Value $content -Encoding utf8
    Write-Host "patched $path"
  } else {
    Write-Host "skip $path (pattern not found)"
  }
}
