import type { CashSession } from '@/modules/cash/types'

/** Session de caisse vue par le directeur financier : caissier, caisse et responsables. */
export interface SessionSummary extends CashSession {
  cashier_name: string
  register_name: string
  closed_by_name: string | null
  validated_by_name: string | null
}

/** Catégories du catalogue (mêmes codes que la base). */
export const CATALOG_CATEGORIES: { value: string; label: string }[] = [
  { value: 'CONSULTATION', label: 'Consultation' },
  { value: 'NURSING', label: 'Soins infirmiers' },
  { value: 'PROCEDURE', label: 'Acte technique' },
  { value: 'SURGERY', label: 'Bloc opératoire' },
  { value: 'MATERNITY', label: 'Maternité' },
  { value: 'LABORATORY', label: 'Laboratoire' },
  { value: 'IMAGING', label: 'Imagerie' },
  { value: 'HOSPITALIZATION', label: 'Hospitalisation' },
  { value: 'OTHER', label: 'Autre' },
]

export function categoryLabel(code: string): string {
  return CATALOG_CATEGORIES.find((c) => c.value === code)?.label ?? code
}
