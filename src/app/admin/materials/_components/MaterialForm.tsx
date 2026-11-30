'use client';

import { useEffect, useMemo, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/Button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { materialFormSchema, type MaterialFormData } from '@/lib/validations/admin';
import { useMaterials } from '@/modules/materials/useMaterials';
import type { Material } from '@/modules/materials/types';
import type { MaterialCategoryTree } from '@/modules/material-categories/types';
import type { SupplierLinkState, SupplierOption, FormatCategoryOption, FormatOption } from '@/components/material/types';
import CategoryModal from './CategoryModal';
import { GeneralSection } from '@/components/material/GeneralSection';
import { PropertiesSection } from '@/components/material/PropertiesSection';
import { PricingSection } from '@/components/material/PricingSection';
import { SuppliersSection } from '@/components/material/SuppliersSection';
import { NotesSection } from '@/components/material/NotesSection';

interface MaterialFormProps {
  material?: Material;
  onClose: () => void;
  onSuccess: () => void;
}

function normalizeString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

const MATERIAL_FORM_UNITS = ['liter', 'ml', 'gram', 'kg', 'unit', 'm2', 'meter', 'pcs', 'sheet'] as const;

function normalizeMaterialUnit(value: unknown): MaterialFormData['unit'] {
  const candidate = typeof value === 'string' ? value.toLowerCase() : 'm2';
  return MATERIAL_FORM_UNITS.includes(candidate as MaterialFormData['unit'])
    ? (candidate as MaterialFormData['unit'])
    : 'm2';
}

function normalizeMaterialConsumptionType(value: unknown): MaterialFormData['consumptionType'] {
  return value === 'DIRECT' ? 'DIRECT' : 'AREA_BASED';
}

export function MaterialForm({ material, onClose, onSuccess }: MaterialFormProps) {
  const { createMaterial, updateMaterial, isLoading, lastError } = useMaterials();
  const [selectedCategory, setSelectedCategory] = useState<MaterialCategoryTree | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isQuickCategoryModalOpen, setIsQuickCategoryModalOpen] = useState(false);
  const [categorySelectorKey, setCategorySelectorKey] = useState(0);
  const [activeTab, setActiveTab] = useState('general');
  const [formatCategory, setFormatCategory] = useState<string>((material as any)?.formatCategoryId ?? '');
  const [formatCategoryOptions, setFormatCategoryOptions] = useState<FormatCategoryOption[]>([]);
  const [formats, setFormats] = useState<FormatOption[]>([]);
  const [supplierOptions, setSupplierOptions] = useState<SupplierOption[]>([]);
  const [supplierLinks, setSupplierLinks] = useState<SupplierLinkState[]>([
    { supplierId: (material?.suppliers?.[0]?.supplierId ?? '') },
  ]);
  const [primarySupplierId, setPrimarySupplierId] = useState<string | null>(
    material?.primarySupplierId ?? material?.suppliers?.[0]?.supplierId ?? null,
  );

  const defaultValues = useMemo<any>(() => ({
    name: material?.name ?? '',
    categoryId: material?.categoryId ?? '',
    colorName: material?.colorName ?? '',
    colorCode: material?.colorCode ?? '',
    thumbnailImage: '',
    macroTextureImage: '',
    consumptionType: normalizeMaterialConsumptionType(material?.consumptionType),
    active: material?.active ?? true,
    sku: material?.sku ?? '',
    unit: normalizeMaterialUnit(material?.unit),
    packagingLabel: material?.packagingLabel ?? '',
    packagingQty: material?.packagingQty?.toString() ?? '',
    packagingPrice: material?.packagingPrice?.toString() ?? '',
    finishType: material?.finishType ?? '',
    texture: material?.properties && typeof material.properties === 'object' && 'texture' in material.properties ? String((material.properties as Record<string, unknown>).texture ?? '') : '',
    stock: normalizeString(material?.stock ?? 0),
    minStock: normalizeString(material?.minStock ?? 0),
    purchasePrice: normalizeString(material?.purchasePrice ?? ''),
    salePrice: normalizeString(material?.salePrice ?? ''),
    salePriceMode: material?.salePriceMode ?? 'amount',
    salePricePercent: normalizeString(material?.salePricePercent ?? ''),
    minimumMarginPercent: normalizeString((material as any)?.minimumMarginPercent ?? '15'),
    thickness: normalizeString(material?.thickness ?? ''),
    density: normalizeString(material?.density ?? ''),
    pricePerSqm: normalizeString(material?.pricePerSqm ?? ''),
    pricePerMeter: normalizeString(material?.pricePerMeter ?? ''),
    pricePerUnit: normalizeString(material?.pricePerUnit ?? ''),
    wastePercent: normalizeString(material?.wastePercent ?? ''),
    formatId: material?.formatId ?? '',
    formatName: material?.formatName ?? '',
    width_mm: material?.width_mm?.toString() ?? '',
    height_mm: material?.height_mm?.toString() ?? '',
    notes: material?.notes ?? '',
    compatibleMethods: [],
    compatibleEquipment: [],
    priceBreaks: [],
  }), [material]);

  const form = useForm<any>({
    resolver: zodResolver(materialFormSchema) as any,
    defaultValues: defaultValues as any,
  });

  useEffect(() => {
    form.reset(defaultValues);
  }, [form, defaultValues]);

  useEffect(() => {
    const inferredFormatCategory =
      (material as any)?.formatCategoryId ??
      formats.find((format) => format.id === material?.formatId)?.category_code ??
      formats.find((format) => format.id === material?.formatId)?.category ??
      '';

    setFormatCategory(inferredFormatCategory);
    setPrimarySupplierId(material?.primarySupplierId ?? material?.suppliers?.[0]?.supplierId ?? null);
    setSupplierLinks(
      material?.suppliers && material.suppliers.length > 0
        ? material.suppliers.map((supplier) => ({ supplierId: supplier.supplierId }))
        : [{ supplierId: '' }],
    );
  }, [material, formats]);

  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [categoriesResponse, formatsResponse, suppliersResponse] = await Promise.all([
          fetch('/api/admin/formats_categories').then((response) => response.json() as Promise<FormatCategoryOption[]>),
          fetch('/api/admin/formats').then((response) => response.json() as Promise<FormatOption[]>),
          fetch('/api/admin/suppliers').then((response) => response.json() as Promise<{ items?: SupplierOption[] }>),
        ]);

        setFormatCategoryOptions(Array.isArray(categoriesResponse) ? categoriesResponse : []);
        setFormats(Array.isArray(formatsResponse) ? formatsResponse : []);
        setSupplierOptions(Array.isArray((suppliersResponse as any)?.items) ? (suppliersResponse as any).items : []);
      } catch {
        setFormatCategoryOptions([]);
        setFormats([]);
        setSupplierOptions([]);
      }
    };

    loadOptions();
  }, []);

  const unit = form.watch('unit');
  const filteredFormats = useMemo(() => {
    if (!formatCategory) return formats;
    return formats.filter((format) => {
      const categoryCode = (format.category ?? format.category_code ?? '').toString();
      return categoryCode === formatCategory;
    });
  }, [formatCategory, formats]);

  const showFormatSelector = ['m2', 'meter', 'sheet'].includes(unit);
  const showWidthField = ['m2', 'meter'].includes(unit);
  const showHeightField = ['m2', 'meter'].includes(unit);
  const showPhysicalDimensionFields = ['m2', 'meter', 'sheet'].includes(unit);

  function handleCategoryChange(categoryId: string, category: MaterialCategoryTree | null) {
    const previousCategoryId = form.getValues('categoryId');
    setSelectedCategory(category);
    form.setValue('categoryId', categoryId);

    if (categoryId === previousCategoryId) {
      return;
    }

    if (category) {
      if (!category.requiresThickness) form.setValue('thickness', '');
      if (!category.requiresDensity) form.setValue('density', '');
      if (!category.requiresPricePerSqm) form.setValue('pricePerSqm', '');
      if (!category.requiresPricePerMeter) form.setValue('pricePerMeter', '');
      if (!category.requiresPricePerUnit) form.setValue('pricePerUnit', '');
      if (!category.requiresWastePercent) form.setValue('wastePercent', '');
    }
  }

  function handleQuickCategorySuccess(success: boolean) {
    setIsQuickCategoryModalOpen(false);
    if (success) {
      setCategorySelectorKey((previous) => previous + 1);
    }
  }

  const onSubmit = async (data: any) => {
    setSubmitError(null);

    const payload: Record<string, unknown> = {
      name: data.name.trim(),
      categoryId: data.categoryId,
      consumptionType: data.consumptionType,
      active: data.active,
      sku: data.sku?.trim() || undefined,
      unit: data.unit,
      stock: Number(data.stock),
      minStock: Number(data.minStock),
      purchasePrice: data.purchasePrice ? Number(data.purchasePrice) : material?.purchasePrice ?? null,
      salePrice: data.salePrice ? Number(data.salePrice) : material?.salePrice ?? null,
      salePriceMode: data.salePriceMode,
      salePricePercent: data.salePricePercent ? Number(data.salePricePercent) : material?.salePricePercent ?? null,
      pricePerSqm: data.pricePerSqm ? Number(data.pricePerSqm) : material?.pricePerSqm ?? null,
      pricePerMeter: data.pricePerMeter ? Number(data.pricePerMeter) : material?.pricePerMeter ?? null,
      pricePerUnit: data.pricePerUnit ? Number(data.pricePerUnit) : material?.pricePerUnit ?? null,
      notes: data.notes?.trim() || undefined,
      finishType: data.finishType || undefined,
      colorName: data.colorName || undefined,
      texture: data.texture || undefined,
      primarySupplierId: primarySupplierId || null,
      suppliers: supplierLinks.filter((link) => link.supplierId).map((link) => ({ supplierId: link.supplierId })),
      ...(data.minimumMarginPercent ? { minimumMarginPercent: Number(data.minimumMarginPercent) } : {}),
      ...(data.priceBreaks && data.priceBreaks.length > 0
        ? {
            priceBreaks: data.priceBreaks.map((row: any) => ({
              qtyMin: Number(row.qtyMin),
              qtyMax: row.qtyMax === '' ? null : Number(row.qtyMax),
              price: Number(row.price),
              discount: Number(row.discount || 0),
            })),
          }
        : {}),
    };

    if (showPhysicalDimensionFields) {
      payload.thickness = data.thickness ? Number(data.thickness) : null;
      payload.density = data.density ? Number(data.density) : null;
    }

    if (formatCategory || (material as any)?.formatCategoryId) {
      payload.formatCategoryId = formatCategory || (material as any)?.formatCategoryId || (formats.find((format) => format.id === (data.formatId || material?.formatId))?.category_code ?? '');
    }

    if (['m2', 'meter', 'sheet'].includes(data.unit)) {
      payload.formatId = data.formatId || material?.formatId || null;
      payload.formatName = data.formatName || material?.formatName || undefined;
      if (showWidthField && data.width_mm) payload.width_mm = Number(data.width_mm);
      if (showHeightField && data.height_mm) payload.height_mm = Number(data.height_mm);
    }

    if (material?.printMethodIds?.length) {
      payload.printMethodIds = material.printMethodIds;
    }

    const response = material
      ? await updateMaterial(material.id, payload as any)
      : await createMaterial(payload as any);

    if (!response) {
      setSubmitError(lastError ?? 'Nu am putut salva materialul');
      return;
    }

    onSuccess();
  };

  return (
    <FormProvider {...form}>
      <form onSubmit={form.handleSubmit(onSubmit as any)} className="space-y-6 p-6">
        {submitError && (
          <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-red-700">{submitError}</div>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-gray-100 p-1">
            {[
              { id: 'general', label: 'General' },
              { id: 'properties', label: 'Proprietăți' },
              { id: 'prices', label: 'Prețuri' },
              { id: 'suppliers', label: 'Furnizori' },
              { id: 'notes', label: 'Note' },
            ].map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className="rounded-lg px-3 py-2 text-sm font-medium capitalize"
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="general" className="space-y-4">
            <GeneralSection
              categoryId={form.watch('categoryId')}
              categorySelectorKey={categorySelectorKey}
              onCategoryChange={handleCategoryChange}
              onOpenQuickCategory={() => setIsQuickCategoryModalOpen(true)}
              skuLoading={false}
              onGenerateSku={() => {}}
              unit={unit}
              formatCategory={formatCategory}
              formatCategoryOptions={formatCategoryOptions}
              onFormatCategoryChange={(value) => {
                setFormatCategory(value);
                if (!value) {
                  form.setValue('formatId', '');
                  form.setValue('formatName', '');
                  form.setValue('width_mm', '');
                  form.setValue('height_mm', '');
                }
              }}
              showFormatSelector={showFormatSelector}
              showWidthField={showWidthField}
              showHeightField={showHeightField}
              filteredFormats={filteredFormats}
              formats={formats}
              formatId={form.watch('formatId')}
              formatName={form.watch('formatName')}
              width_mm={form.watch('width_mm')}
              height_mm={form.watch('height_mm')}
              onFormatNameDirty={() => undefined}
            />
          </TabsContent>

          <TabsContent value="properties" className="space-y-4">
            <PropertiesSection
              unit={unit}
              showThicknessField={Boolean(selectedCategory?.requiresThickness || showPhysicalDimensionFields)}
              showDensityField={Boolean(selectedCategory?.requiresDensity || showPhysicalDimensionFields)}
            />
          </TabsContent>

          <TabsContent value="prices" className="space-y-4">
            <PricingSection unit={unit} />
          </TabsContent>

          <TabsContent value="suppliers" className="space-y-4">
            <SuppliersSection
              suppliers={supplierOptions}
              primarySupplierId={primarySupplierId}
              onPrimarySupplierChange={setPrimarySupplierId}
              supplierLinks={supplierLinks}
              onSupplierLinksChange={setSupplierLinks}
            />
          </TabsContent>

          <TabsContent value="notes" className="space-y-4">
            <NotesSection />
          </TabsContent>
        </Tabs>

        <div className="flex justify-end gap-3 border-t pt-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Anulează
          </Button>
          <Button type="submit" variant="primary" loading={isLoading}>
            {material ? 'Actualizează' : 'Creează'}
          </Button>
        </div>

        {isQuickCategoryModalOpen && (
          <CategoryModal
            category={null}
            parentId={null}
            onClose={handleQuickCategorySuccess}
          />
        )}
      </form>
    </FormProvider>
  );
}
