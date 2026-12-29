import { toServiceError } from '@/core/data/serviceError'
import { formatDate } from '@/core/format/dates'
import { getSupabase } from '@/core/supabase/client'
import type { Database } from '@/core/supabase/database.types'

export type DiagnosisRow = Database['public']['Tables']['diagnoses']['Row']
export type MedicationRow = Database['public']['Tables']['medications']['Row']

/** Diagnostics dont le code, le nom ou un autre nom contient tous les mots (20 au plus). */
export async function searchDiagnoses(query: string): Promise<DiagnosisRow[]> {
  const { data, error } = await getSupabase().rpc('search_diagnoses', { p_query: query })
  if (error) throw toServiceError(error)
  return data
}

/** Médicaments dont le nom, la DCI ou le code contient tous les mots (20 au plus). */
export async function searchMedications(query: string): Promise<MedicationRow[]> {
  const { data, error } = await getSupabase().rpc('search_medications', { p_query: query })
  if (error) throw toServiceError(error)
  return data
}

export type NationalMedicineRow = Database['public']['Functions']['search_national_medicines']['Returns'][number]

/** Un médicament à prescrire : du référentiel, ou du répertoire national (repris en texte, avec sa DCI). */
export interface MedicineOption {
  id: string
  label: string
  /** Ligne du référentiel ; null pour un produit du répertoire national. */
  row: MedicationRow | null
  /** À savoir avant de le choisir (« autorisation expirée le 31/05/2025 »). */
  note: string | null
}

const nationalNote = (n: NationalMedicineRow) =>
  n.status === 'EXPIRED' ? `autorisation expirée le ${formatDate(n.expires_on)}` : n.status === 'VALID' ? null : 'date d’autorisation inconnue'

async function searchNational(query: string): Promise<NationalMedicineRow[]> {
  const { data, error } = await getSupabase().rpc('search_national_medicines', { p_query: query, p_limit: 50 })
  if (error) throw toServiceError(error)
  return data
}

/**
 * Le référentiel d'abord, puis les produits du répertoire national (autorisations en cours en premier).
 * Une des deux listes en panne ne prive pas de l'autre.
 */
export async function searchMedicines(query: string): Promise<MedicineOption[]> {
  const [known, national] = await Promise.allSettled([searchMedications(query), searchNational(query)])
  if (known.status === 'rejected' && (national.status === 'rejected' || national.value.length === 0)) throw known.reason
  if (national.status === 'rejected' && known.status === 'fulfilled' && known.value.length === 0) throw national.reason
  const rows = known.status === 'fulfilled' ? known.value : []
  // Même produit autorisé deux fois (ancien et nouveau numéro) : celui en cours, classé premier, suffit.
  const products = new Map<string, NationalMedicineRow>()
  for (const n of national.status === 'fulfilled' ? national.value : []) if (!products.has(n.label)) products.set(n.label, n)
  return [
    ...rows.map((m) => ({ id: m.id, label: m.name, row: m, note: null })),
    ...[...products.values()].map((n) => ({ id: n.id, label: n.label, row: null, note: nationalNote(n) })),
  ]
}

/** Texte repris du répertoire national, et non écrit par le médecin. */
export const isNationalLabel = (text: string) => /\(DCI : .*\)$/.test(text)
