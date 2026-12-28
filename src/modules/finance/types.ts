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
  { value: 'SUPPLIES', label: 'Articles de soins' },
  { value: 'OTHER', label: 'Autre' },
]

export function categoryLabel(code: string): string {
  return CATALOG_CATEGORIES.find((c) => c.value === code)?.label ?? code
}

/** Famille de prestations et la catégorie qui la contient. */
export interface ServiceFamily {
  /** « 01-03 » : catégorie, puis famille. */
  code: string
  name: string
  group_code: string
  group_name: string
}

/** Une modification tracée (journal d'audit) : quand, qui, quoi. */
export interface ChangeEntry {
  occurred_at: string
  /** Table modifiée (assureur ou ses taux), quand l'historique en mélange plusieurs. */
  table_name?: string
  action: string
  user_name: string
  changed_fields: string[] | null
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
}

export interface Insurer {
  id: string
  code: string
  name: string
  correspondent_name: string | null
  correspondent_phone: string | null
  correspondent_email: string | null
  address: string | null
  phone: string | null
  email: string | null
  is_active: boolean
  updated_at: string
  /** Taux habituels proposés pour une nouvelle carte, par catégorie (%). */
  rates: Record<string, number>
}

export interface InsurerReceivable {
  insurer_id: string
  insurer_code: string
  insurer_name: string
  invoice_count: number
  total_amount: number
  insurer_amount: number
  patient_amount: number
  /** Payé par l'assureur, ou abandonné par la clinique. */
  settled_amount: number
  remaining_amount: number
}

/** Dérogation sur attestation de renouvellement (tarif assuré maintenu après la fin de la carte). */
export interface RenewalAttestation {
  id: string
  status: 'ACTIVE' | 'WITHDRAWN'
  reference: string
  attested_on: string
  grace_until: string
  patient_id: string
  patient_name: string
  patient_number: string
  insurer_code: string
  card_number: string
  card_valid_to: string
  recorded_at: string
  recorded_by_name: string | null
  withdrawn_at: string | null
  withdrawn_by_name: string | null
  withdraw_reason: string | null
  invoice_count: number
  insurer_amount: number
}
