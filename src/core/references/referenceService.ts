import { toServiceError } from '@/core/data/serviceError'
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
