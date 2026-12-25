import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Dashboard } from '../types'

/** Tableau de bord d'un profil de la personne connectée (le premier si `role` est vide). */
export async function getDashboard(facilityId: string, role: string | null): Promise<Dashboard> {
  const { data, error } = await getSupabase().rpc('dashboard', { p_facility_id: facilityId, ...(role ? { p_role: role } : {}) })
  if (error) throw toServiceError(error)
  return data as unknown as Dashboard
}
