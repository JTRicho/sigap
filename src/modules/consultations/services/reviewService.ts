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

export interface ReviewState {
  /** Dernière relecture aboutie. */
  last: Review | null
  /** Une demande attend encore sa réponse, même après avoir rechargé la page. */
  pending: boolean
}

/** Passé ce délai, la base tient une demande sans réponse pour perdue. */
const PENDING_LIMIT = 3 * 60_000
const FAILED = 'La relecture par l’IA n’a pas abouti. Réessayez, ou relisez vous-même : vous pouvez signer sans elle.'

export async function isReviewEnabled(facilityId: string): Promise<boolean> {
  const { data, error } = await getSupabase()
    .from('ai_settings').select('consultation_review_enabled').eq('facility_id', facilityId).maybeSingle()
  if (error) throw toServiceError(error)
  return data?.consultation_review_enabled ?? false
}

/** Relectures demandées par le médecin connecté pour cette consultation. */
export async function getReviewState(consultationId: string): Promise<ReviewState> {
  const { data, error } = await getSupabase()
    .from('consultation_reviews')
    .select('id, status, requested_at, consultation_updated_at, remarks:consultation_review_remarks(*)')
    .eq('consultation_id', consultationId)
    .in('status', ['DONE', 'PENDING'])
    .order('requested_at', { ascending: false })
    .order('position', { referencedTable: 'consultation_review_remarks' })
    .limit(5)
  if (error) throw toServiceError(error)
  return {
    last: data.find((r) => r.status === 'DONE') ?? null,
    pending: data.some((r) => r.status === 'PENDING' && Date.now() - Date.parse(r.requested_at) < PENDING_LIMIT),
  }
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
