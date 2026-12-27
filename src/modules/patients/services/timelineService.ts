import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { TimelineEvent, TimelineKind } from '../timelineTypes'

/** Événements médicaux du patient, du plus récent au plus ancien, selon les droits de la personne connectée. */
export async function getTimeline(patientId: string, kinds: TimelineKind[] | null, limit: number, before?: string): Promise<TimelineEvent[]> {
  const { data, error } = await getSupabase().rpc('patient_timeline', {
    p_patient_id: patientId, p_kinds: kinds ?? undefined, p_limit: limit, p_before: before,
  })
  if (error) throw toServiceError(error)
  return (data ?? []) as unknown as TimelineEvent[]
}
