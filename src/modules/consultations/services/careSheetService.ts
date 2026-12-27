import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { UsedProduct } from '@/modules/hospitalization/services/careService'
import type { ProductSource, UnlinkedAdministration } from '@/modules/hospitalization/types'
import type { CareBoardRow, CareSession, SheetCare } from '../types'

/** Soins prescrits en consultation qui restent à faire dans l'établissement. */
export async function listBoard(facilityId: string): Promise<CareBoardRow[]> {
  const { data, error } = await getSupabase().rpc('consultation_care_board', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as CareBoardRow[]
}

/** Feuille de soins d'un patient : tous ses soins prescrits en consultation et leurs séances. */
export async function listPatientCares(patientId: string): Promise<SheetCare[]> {
  const { data, error } = await getSupabase()
    .from('consultation_cares')
    .select('*, ordered:profiles!consultation_cares_ordered_by_fkey(display_name), '
      + 'stopped:profiles!consultation_cares_stopped_by_fkey(display_name), '
      + 'sessions:consultation_care_sessions(*, performer:profiles!consultation_care_sessions_performed_by_fkey(display_name))')
    .eq('patient_id', patientId)
    .neq('status', 'PLANNED')
    .order('activated_at', { ascending: false })
    .order('position')
    .order('performed_at', { referencedTable: 'consultation_care_sessions' })
    .limit(100)
  if (error) throw toServiceError(error)
  type Name = { display_name: string } | null
  type Row = Omit<SheetCare, 'orderedByName' | 'stoppedByName' | 'sessions'> & {
    ordered: Name
    stopped: Name
    sessions: (Omit<CareSession, 'performerName'> & { performer: Name })[]
  }
  return (data as unknown as Row[]).map(({ ordered, stopped, sessions, ...row }) => ({
    ...row,
    orderedByName: ordered?.display_name ?? null,
    stoppedByName: stopped?.display_name ?? null,
    sessions: sessions.map(({ performer, ...s }) => ({ ...s, performerName: performer?.display_name ?? null })),
  }))
}

/** Produits donnés au patient et notés seulement dans la pharmacie (3 derniers jours). */
export async function listUnlinked(patientId: string, facilityId: string): Promise<UnlinkedAdministration[]> {
  const { data, error } = await getSupabase().rpc('consultation_unlinked_administrations', { p_patient_id: patientId, p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export interface SessionInput {
  careId: string
  done: boolean
  performedAt?: string
  notDoneReason?: string
  doseGiven?: string
  result?: string
  source?: ProductSource
  products?: UsedProduct[]
  note?: string
  overrideReason?: string
  requestId: string
}

export async function recordSession(v: SessionInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_consultation_care', {
    p_care_id: v.careId,
    p_outcome: v.done ? 'DONE' : 'NOT_DONE',
    p_performed_at: v.performedAt,
    p_not_done_reason: v.notDoneReason,
    p_dose_given: v.doseGiven,
    p_result: v.result,
    p_product_source: v.source,
    p_products: (v.products ?? []) as unknown as Record<string, string>[],
    p_note: v.note,
    p_override_reason: v.overrideReason,
    p_request_id: v.requestId,
  })
  if (error) throw toServiceError(error)
}

export async function markSessionError(session: Pick<CareSession, 'id' | 'updated_at'>, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('mark_consultation_care_error', {
    p_session_id: session.id, p_expected_updated_at: session.updated_at, p_reason: reason,
  })
  if (error) throw toServiceError(error)
}

export async function stopCare(care: Pick<SheetCare, 'id' | 'updated_at'>, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('stop_consultation_care', {
    p_care_id: care.id, p_expected_updated_at: care.updated_at, p_reason: reason,
  })
  if (error) throw toServiceError(error)
}
