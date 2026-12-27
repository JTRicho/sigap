import { toServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { getSupabase } from '@/core/supabase/client'
import type { VitalMeasures, VitalSigns, VitalSignsWithAuthor } from '../types'

const SELECT_WITH_AUTHOR = '*, author:profiles!vital_signs_recorded_by_fkey(display_name), corrector:profiles!vital_signs_updated_by_fkey(display_name)'

type RowWithAuthor = VitalSigns & { author: { display_name: string } | null; corrector?: { display_name: string } | null }
function withAuthor({ author, corrector, ...row }: RowWithAuthor): VitalSignsWithAuthor {
  // Corrigée après coup : on nomme aussi la personne qui l'a fait.
  const corrected = row.updated_by !== null && row.updated_at !== row.created_at
  return { ...row, recorded_by_name: author?.display_name ?? null, corrected_by_name: corrected ? (corrector?.display_name ?? null) : null }
}

function toArgs(m: VitalMeasures) {
  return {
    p_temperature: m.temperature ?? undefined,
    p_systolic_bp: m.systolicBp ?? undefined,
    p_diastolic_bp: m.diastolicBp ?? undefined,
    p_heart_rate: m.heartRate ?? undefined,
    p_respiratory_rate: m.respiratoryRate ?? undefined,
    p_oxygen_saturation: m.oxygenSaturation ?? undefined,
    p_weight: m.weight ?? undefined,
    p_height: m.height ?? undefined,
    p_notes: m.notes || undefined,
  }
}

/** Dernières prises de constantes d'un patient (saisies annulées exclues). */
export async function listForPatient(patientId: string, limit = 10): Promise<VitalSignsWithAuthor[]> {
  const { data, error } = await getSupabase()
    .from('vital_signs')
    .select(SELECT_WITH_AUTHOR)
    .eq('patient_id', patientId)
    .eq('status', 'ACTIVE')
    .order('recorded_at', { ascending: false })
    .limit(limit)
  if (error) throw toServiceError(error)
  return (data as RowWithAuthor[]).map(withAuthor)
}

export type TodayVitals = VitalSignsWithAuthor & {
  patient: { last_name: string; first_name: string; patient_number: string; birth_date: string } | null
}

/** Constantes prises aujourd'hui (heure du Bénin) dans l'établissement. */
export async function listToday(facilityId: string): Promise<TodayVitals[]> {
  const { data, error } = await getSupabase()
    .from('vital_signs')
    .select(`${SELECT_WITH_AUTHOR}, patient:patients(last_name, first_name, patient_number, birth_date)`)
    .eq('facility_id', facilityId)
    .eq('status', 'ACTIVE')
    .gte('recorded_at', `${todayIso()}T00:00:00+01:00`)
    .order('recorded_at', { ascending: false })
    .limit(100)
  if (error) throw toServiceError(error)
  return (data as (RowWithAuthor & Pick<TodayVitals, 'patient'>)[]).map((row) => ({
    ...withAuthor(row),
    patient: row.patient,
  }))
}

export async function getVitalSigns(id: string): Promise<VitalSigns | null> {
  const { data, error } = await getSupabase().from('vital_signs').select('*').eq('id', id).maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

export interface RecordInput {
  patientId: string
  facilityId: string
  encounterId?: string
  /** Ticket du poste à terminer dans la même opération. */
  completeTicketId?: string
  measures: VitalMeasures
}

export async function recordVitalSigns(input: RecordInput): Promise<VitalSigns> {
  const { data, error } = await getSupabase().rpc('record_vital_signs', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_encounter_id: input.encounterId,
    p_complete_ticket_id: input.completeTicketId,
    ...toArgs(input.measures),
  })
  if (error) throw toServiceError(error)
  return data
}

export async function correctVitalSigns(id: string, expectedUpdatedAt: string, measures: VitalMeasures) {
  const { data, error } = await getSupabase().rpc('correct_vital_signs', {
    p_vital_signs_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    ...toArgs(measures),
  })
  if (error) throw toServiceError(error)
  return data
}

export async function markEnteredInError(id: string, expectedUpdatedAt: string) {
  const { data, error } = await getSupabase().rpc('correct_vital_signs', {
    p_vital_signs_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_entered_in_error: true,
  })
  if (error) throw toServiceError(error)
  return data
}
