import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { JournalEntry, JournalFilters } from '../types'

/** Nombre de lignes rendues par la base à chaque appel. */
export const JOURNAL_PAGE = 100

/** Journal des actions sur les consultations, du plus récent au plus ancien ; `before` donne la suite. */
export async function listJournal(filters: JournalFilters, before?: string): Promise<JournalEntry[]> {
  const { data, error } = await getSupabase().rpc('consultation_journal', {
    p_facility_id: filters.facilityId,
    p_from: filters.from,
    p_to: filters.to,
    p_search: filters.search.trim() || undefined,
    p_before: before,
  })
  if (error) throw toServiceError(error)
  return data
}
