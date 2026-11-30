import { safeRedirect } from '@/lib/serverSafe';

export default function EquipmentTypeCatalogPage() {
  return safeRedirect('/admin/machines?mode=admin');
}
