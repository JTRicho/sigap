import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Tables } from '@/core/supabase/database.types'

export type ReviewRemark = Tables<'consultation_review_remarks'>
export type Decision = 'ACCEPTED' | 'DISMISSED'
export interface Review {
  id: string
  requested_at: string
  /** Version du brouillon qui a été relue. */
  consultation_updated_at: string
  remarks: ReviewRemark[]
}

const FAILED = 'La relecture par l’IA n’a pas abouti. Réessayez, ou relisez vous-même : vous pouvez signer sans elle.'

export async function isReviewEnabled(facilityId: string): Promise<boolean> {
  const { data, error } = await getSupabase()
    .from('ai_settings').select('consultation_review_enabled').eq('facility_id', facilityId).maybeSingle()
  if (error) throw toServiceError(error)
  return data?.consultation_review_enabled ?? false
}

/** Dernière relecture aboutie du médecin connecté. */
export async function getLastReview(consultationId: string): Promise<Review | null> {
  const { data, error } = await getSupabase()
    .from('consultation_reviews')
    .select('id, requested_at, consultation_updated_at, remarks:consultation_review_remarks(*)')
    .eq('consultation_id', consultationId)
    .eq('status', 'DONE')
    .order('requested_at', { ascending: false })
    .order('position', { referencedTable: 'consultation_review_remarks' })
    .limit(1)
    .maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

/** Demande la relecture du brouillon enregistré (de quelques secondes à deux minutes). */
export async function requestReview(consultationId: string, updatedAt: string): Promise<void> {
  const { data, error } = await getSupabase().functions.invoke<{ reviewId?: string; problem?: string; code?: string }>(
    'review-consultation', { body: { consultationId, updatedAt } },
  )
  if (error || !data?.reviewId) throw new ServiceError(data?.problem ?? FAILED, data?.code ?? null)
}

export async function decideRemark(remarkId: string, decision: Decision): Promise<ReviewRemark> {
  const { data, error } = await getSupabase().rpc('decide_review_remark', { p_remark_id: remarkId, p_decision: decision })
  if (error) throw toServiceError(error)
  return data
}
