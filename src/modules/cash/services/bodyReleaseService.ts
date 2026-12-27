import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'

/** Retrait du corps d'un patient décédé. Montant, actes et motif sont vides pour qui ne voit pas les factures. */
export interface BodyReleaseStatus {
  /** Décédée pendant une admission en maternité : voir d'abord avec la direction. */
  maternal: boolean
  to_settle: boolean
  amount_due: number | null
  /** Une partie est due sur un autre site : elle s'y règle. */
  other_site: boolean
  unbilled: string[] | null
  approval: { approved_at: string; approved_by_name: string | null; reason: string | null } | null
  release: { released_at: string; received_by: string; relationship: string; released_by_name: string | null } | null
}

interface Target {
  patientId: string
  facilityId: string
}

export async function getBodyRelease({ patientId, facilityId }: Target): Promise<BodyReleaseStatus | null> {
  const { data, error } = await getSupabase().rpc('body_release_status', { p_patient_id: patientId, p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as BodyReleaseStatus | null
}

export interface RecordReleaseInput extends Target {
  receivedBy: string
  relationship: string
  identityDocument: string
}

export async function recordBodyRelease(input: RecordReleaseInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_body_release', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_received_by: input.receivedBy,
    p_relationship: input.relationship,
    p_identity_document: input.identityDocument,
  })
  if (error) throw toServiceError(error)
}

const DECISIONS = {
  approve: 'approve_body_release',
  withdraw: 'withdraw_body_release_approval',
  cancel: 'cancel_body_release',
} as const
export type ReleaseDecision = keyof typeof DECISIONS

/** Direction : autoriser avant le paiement, retirer cet accord, ou annuler un retrait noté par erreur. */
export async function decideBodyRelease({ patientId, facilityId, decision, reason }: Target & { decision: ReleaseDecision; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc(DECISIONS[decision], { p_patient_id: patientId, p_facility_id: facilityId, p_reason: reason })
  if (error) throw toServiceError(error)
}
