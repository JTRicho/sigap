import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  ArrivalFields, BoardRow, SignCategory, SignSetting, TriageFindings, TriageLevel, TriageSign, TriageSuggestion, VisitResult, VisitVersion,
} from '../types'

const opt = (v: string) => (v.trim() === '' ? undefined : v)

export async function getBoard(facilityId: string): Promise<BoardRow[]> {
  const { data, error } = await getSupabase().rpc('emergency_board', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function listLevels(): Promise<TriageLevel[]> {
  const { data, error } = await getSupabase().from('emergency_triage_levels')
    .select('level, name, max_wait_minutes, description, updated_at').order('level')
  if (error) throw toServiceError(error)
  return data
}

export async function listSigns(): Promise<TriageSign[]> {
  const { data, error } = await getSupabase().from('emergency_triage_signs')
    .select('id, name, level, category').eq('is_active', true).order('level').order('name')
  if (error) throw toServiceError(error)
  return data as TriageSign[]
}

/** Tous les signes, retirés compris : écran des réglages. */
export async function listAllSigns(): Promise<SignSetting[]> {
  const { data, error } = await getSupabase().from('emergency_triage_signs')
    .select('id, name, level, category, is_active, updated_at').order('level').order('name')
  if (error) throw toServiceError(error)
  return data as SignSetting[]
}

export async function setLevel(input: { level: number; name: string; minutes: number; description: string; updatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('set_emergency_triage_level', {
    p_level: input.level, p_name: input.name, p_max_wait_minutes: input.minutes, p_description: opt(input.description), p_expected_updated_at: input.updatedAt,
  })
  if (error) throw toServiceError(error)
}

/** Ajoute (id vide) ou modifie un signe ; il se retire du tri, il ne s'efface pas. */
export async function setSign(input: { id: string | null; name: string; level: number; category: SignCategory; isActive: boolean; updatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('set_emergency_triage_sign', {
    p_id: input.id as string, p_name: input.name, p_level: input.level, p_category: input.category, p_is_active: input.isActive,
    p_expected_updated_at: input.updatedAt ?? undefined,
  })
  if (error) throw toServiceError(error)
}

export async function registerArrival(
  input: ArrivalFields & { patientId: string; facilityId: string; allergies: string; requestId: string },
): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('register_emergency_arrival', {
    p_patient_id: input.patientId, p_facility_id: input.facilityId, p_reason: input.reason, p_arrival_mode: input.mode,
    p_arrived_at: input.arrivedAt, p_accompanied_by: opt(input.accompaniedBy), p_allergies: opt(input.allergies),
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

export async function registerUnknown(
  input: ArrivalFields & { facilityId: string; gender: string; age: number; ageMonths?: number; requestId: string },
): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('register_unknown_emergency', {
    p_facility_id: input.facilityId, p_gender: input.gender, p_estimated_age: input.age, p_estimated_age_months: input.ageMonths,
    p_reason: input.reason, p_arrival_mode: input.mode, p_arrived_at: input.arrivedAt,
    p_accompanied_by: opt(input.accompaniedBy), p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

const findingsArgs = (f: TriageFindings) => ({
  p_sign_ids: f.signIds, p_consciousness: f.consciousness || undefined, p_pain_score: f.painScore ?? undefined,
  p_vitals: f.vitals ? { ...f.vitals } : undefined,
})

export async function suggestTriage(visitId: string, findings: TriageFindings): Promise<TriageSuggestion> {
  const { data, error } = await getSupabase().rpc('suggest_emergency_triage', { p_visit_id: visitId, ...findingsArgs(findings) })
  if (error) throw toServiceError(error)
  return data as unknown as TriageSuggestion
}

export async function saveTriage(
  visit: VisitVersion,
  input: TriageFindings & { level: number; notes: string; allergies: string; location: string; overrideReason: string },
): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('triage_emergency_patient', {
    p_visit_id: visit.id, p_expected_updated_at: visit.updatedAt, p_level: input.level, ...findingsArgs(input),
    p_notes: opt(input.notes), p_allergies: opt(input.allergies), p_location: opt(input.location),
    p_override_reason: opt(input.overrideReason),
  })
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

export interface Identity {
  lastName: string
  firstName: string
  gender: string
  /** AAAA-MM-JJ. */
  birthDate: string
  birthDateIsEstimated: boolean
  phone: string
  contactName: string
  contactRelationship: string
  contactPhone: string
}

export async function identifyPatient(visit: VisitVersion, input: Identity): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('identify_emergency_patient', {
    p_visit_id: visit.id, p_expected_updated_at: visit.updatedAt, p_last_name: input.lastName, p_first_name: input.firstName,
    p_gender: input.gender, p_birth_date: input.birthDate, p_birth_date_is_estimated: input.birthDateIsEstimated,
    p_phone: opt(input.phone), p_contact_name: opt(input.contactName), p_contact_relationship: opt(input.contactRelationship),
    p_contact_phone: opt(input.contactPhone),
  })
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

export type WaitingAction = 'handOver' | 'unseen' | 'redirect' | 'cancel'

/** Fin d'un passage avant que le médecin des urgences ait vu le patient. */
export async function endWaiting(action: WaitingAction, visit: VisitVersion, text: string): Promise<VisitResult> {
  const supabase = getSupabase()
  const base = { p_visit_id: visit.id, p_expected_updated_at: visit.updatedAt }
  const { data, error } = await (action === 'handOver' ? supabase.rpc('hand_over_emergency_visit', base)
    : action === 'unseen' ? supabase.rpc('close_unseen_emergency', { ...base, p_notes: opt(text) })
      : action === 'redirect' ? supabase.rpc('redirect_emergency_visit', { ...base, p_notes: opt(text) })
        : supabase.rpc('cancel_emergency_visit', { ...base, p_reason: text }))
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}
