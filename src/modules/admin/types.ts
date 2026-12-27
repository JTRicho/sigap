import type { Database } from '@/core/supabase/database.types'

type JournalRow = Database['public']['Functions']['consultation_journal']['Returns'][number]

/** Une ligne du journal : qui, quoi, quand, sur quelle consultation. L'auteur manque si le système a agi seul. */
export type JournalEntry = Omit<JournalRow, 'user_name'> & { user_name: string | null }

export interface JournalFilters {
  facilityId: string
  from: string
  to: string
  search: string
}
