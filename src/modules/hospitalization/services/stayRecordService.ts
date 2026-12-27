import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { DeathCorrectionResult } from '../components/deathCorrectionRules'
import type { Discharge, DischargeType, NursingNote, StayRecord, Visit } from '../types'
import type { Versioned } from './hospitalizationService'

type Name = { display_name: string } | null

const opt = (v: string) => (v.trim() === '' ? undefined : v)

/** Visites, transmissions et décisions de sortie d'un séjour, erreurs signalées comprises. */
export async function getStayRecord(admissionId: string): Promise<StayRecord> {
  const supabase = getSupabase()
  const [visits, notes, discharges] = await Promise.all([
    supabase.from('inpatient_visits').select('*, author:profiles!inpatient_visits_doctor_id_fkey(display_name)')
      .eq('admission_id', admissionId).order('visited_at', { ascending: false }).order('created_at', { ascending: false }),
    supabase.from('nursing_notes').select('*, author:profiles!nursing_notes_author_id_fkey(display_name)')
      .eq('admission_id', admissionId).order('noted_at', { ascending: false }).order('created_at', { ascending: false }),
    supabase.from('discharges').select('*, doctor:profiles!discharges_doctor_id_fkey(display_name), '
      + 'revoker:profiles!discharges_revoked_by_fkey(display_name), '
      + 'addenda:discharge_addenda(id, content, created_at, author:profiles!discharge_addenda_author_id_fkey(display_name))')
      .eq('admission_id', admissionId).order('signed_at', { ascending: false }),
  ])
  for (const { error } of [visits, notes, discharges]) if (error) throw toServiceError(error)
  const named = <T extends { author: Name }>({ author, ...row }: T) => ({ ...row, authorName: author?.display_name ?? null })
  type AddendumJoin = { id: string; content: string; created_at: string; author: Name }
  type DischargeJoin = Omit<Discharge, 'doctorName' | 'revokedByName' | 'addenda'> & { doctor: Name; revoker: Name; addenda: AddendumJoin[] }
  return {
    visits: (visits.data as unknown as (Visit & { author: Name })[]).map(named),
    notes: (notes.data as unknown as (NursingNote & { author: Name })[]).map(named),
    discharges: (discharges.data as unknown as DischargeJoin[]).map(({ doctor, revoker, addenda, ...d }) => ({
      ...d,
      doctorName: doctor?.display_name ?? null,
      revokedByName: revoker?.display_name ?? null,
      addenda: addenda.map(named).sort((a, b) => a.created_at.localeCompare(b.created_at)),
    })),
  }
}

/** « requestId » : un envoi répété après une coupure réseau ne crée pas de doublon. */
export async function recordVisit(input: {
  admissionId: string; observations: string; plan: string; at?: string; requestId: string
}): Promise<void> {
  const { error } = await getSupabase().rpc('record_inpatient_visit', {
    p_admission_id: input.admissionId, p_observations: input.observations, p_plan: opt(input.plan),
    p_visited_at: input.at, p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
}

export async function recordNote(input: {
  admissionId: string; content: string; topic: string; important: boolean; at?: string; requestId: string
}): Promise<void> {
  const { error } = await getSupabase().rpc('record_nursing_note', {
    p_admission_id: input.admissionId, p_content: input.content, p_topic: opt(input.topic),
    p_is_important: input.important, p_noted_at: input.at, p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
}

export type EntryKind = 'VISIT' | 'NOTE' | 'PERFORMANCE'

/** L'auteur signale sa visite, sa transmission ou son soin comme erroné ; rien ne s'efface. */
export async function markError(kind: EntryKind, entry: Versioned, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('mark_care_error', {
    p_kind: kind, p_id: entry.id, p_expected_updated_at: entry.updatedAt, p_reason: reason,
  })
  if (error) throw toServiceError(error)
}

export async function setAllergies(a: Versioned, allergies: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_admission_allergies', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_allergies: allergies,
  })
  if (error) throw toServiceError(error)
}

export async function correctAdmissionTime(a: Versioned, at: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('correct_admission_time', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_admitted_at: at, p_reason: reason,
  })
  if (error) throw toServiceError(error)
}

export interface DischargeFields {
  type: DischargeType
  diagnosis: string
  summary: string
  followUp: string
  destination: string
  /** Heure du décès, seulement pour un décès. */
  diedAt?: string
}

export async function orderDischarge(a: Versioned, input: DischargeFields): Promise<void> {
  const { error } = await getSupabase().rpc('order_discharge', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_discharge_type: input.type,
    p_final_diagnosis: input.diagnosis, p_summary: input.summary, p_follow_up_instructions: opt(input.followUp),
    p_destination: opt(input.destination), p_died_at: input.diedAt,
  })
  if (error) throw toServiceError(error)
}

export async function revokeDischarge(a: Versioned, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('revoke_discharge', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_reason: reason,
  })
  if (error) throw toServiceError(error)
}

/** Décès déclaré par erreur : les autres champs seulement si le patient a déjà quitté son lit. */
export async function correctDeath(a: Versioned, input: DischargeCorrection): Promise<DeathCorrectionResult> {
  const { data, error } = await getSupabase().rpc('correct_discharge_death', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_reason: input.reason, p_discharge_type: opt(input.outcome),
    p_final_diagnosis: opt(input.diagnosis), p_summary: opt(input.summary), p_follow_up_instructions: opt(input.followUp),
    p_destination: opt(input.destination),
  })
  if (error) throw toServiceError(error)
  return data as unknown as DeathCorrectionResult
}
export interface DischargeCorrection {
  reason: string
  outcome: string
  destination: string
  diagnosis: string
  summary: string
  followUp: string
}

export async function confirmDeparture(a: Versioned, at?: string): Promise<void> {
  const { error } = await getSupabase().rpc('confirm_departure', {
    p_admission_id: a.id, p_expected_updated_at: a.updatedAt, p_left_at: at,
  })
  if (error) throw toServiceError(error)
}

export async function addAddendum(input: { dischargeId: string; content: string; requestId: string }): Promise<void> {
  const { error } = await getSupabase().rpc('add_discharge_addendum', {
    p_discharge_id: input.dischargeId, p_content: input.content, p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
}
