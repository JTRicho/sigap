import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  Allergy, AllergyInput, HistoryInput, HistoryItem, MedicalKind, MedicalSummary, MedicalTopic, Treatment, TreatmentInput,
} from '../medicalTypes'

const text = (value: string) => value.trim() || undefined

/** Allergies, antécédents et traitements du patient, sauf les lignes saisies par erreur. */
export async function getMedicalSummary(patientId: string): Promise<MedicalSummary> {
  const supabase = getSupabase()
  const people = (table: string) =>
    `recorder:profiles!${table}_recorded_by_fkey(display_name), closer:profiles!${table}_closed_by_fkey(display_name)`
  const [allergies, history, treatments, none, mentions] = await Promise.all([
    supabase.from('patient_allergies').select(`*, ${people('patient_allergies')}`)
      .eq('patient_id', patientId).neq('status', 'ENTERED_IN_ERROR').order('recorded_at'),
    supabase.from('patient_history_items').select(`*, diagnosis:diagnoses(code), ${people('patient_history_items')}`)
      .eq('patient_id', patientId).neq('status', 'ENTERED_IN_ERROR').order('recorded_at'),
    supabase.from('patient_treatments').select(`*, medication:medications(name, atc_code), ${people('patient_treatments')}`)
      .eq('patient_id', patientId).neq('status', 'ENTERED_IN_ERROR').order('recorded_at'),
    supabase.from('patient_medical_summaries').select('*').eq('patient_id', patientId).maybeSingle(),
    supabase.rpc('patient_medical_mentions', { p_patient_id: patientId }),
  ])
  for (const result of [allergies, history, treatments, none, mentions]) {
    if (result.error) throw toServiceError(result.error)
  }
  return {
    allergies: allergies.data as unknown as Allergy[],
    history: history.data as unknown as HistoryItem[],
    treatments: treatments.data as unknown as Treatment[],
    none: none.data,
    mentions: mentions.data ?? [],
  }
}

export async function addAllergy(patientId: string, values: AllergyInput): Promise<void> {
  const { error } = await getSupabase().rpc('add_patient_allergy', {
    p_patient_id: patientId,
    p_substance: values.substance,
    p_category: values.category,
    p_reaction: text(values.reaction),
    p_severity: text(values.severity),
  })
  if (error) throw toServiceError(error)
}

export async function addHistoryItem(patientId: string, values: HistoryInput): Promise<void> {
  const { error } = await getSupabase().rpc('add_patient_history_item', {
    p_patient_id: patientId,
    p_category: values.category,
    p_diagnosis_id: text(values.diagnosisId),
    p_label: text(values.label),
    p_onset_year: values.onsetYear.trim() ? Number(values.onsetYear) : undefined,
    p_notes: text(values.notes),
  })
  if (error) throw toServiceError(error)
}

export async function addTreatment(patientId: string, values: TreatmentInput): Promise<void> {
  const { error } = await getSupabase().rpc('add_patient_treatment', {
    p_patient_id: patientId,
    p_medication_id: text(values.medicationId),
    p_free_text: text(values.freeText),
    p_posology: text(values.posology),
    p_reason: text(values.reason),
    p_started_on: text(values.startedOn),
  })
  if (error) throw toServiceError(error)
}

/** status : INACTIVE (allergie écartée), RESOLVED (antécédent guéri), STOPPED (traitement arrêté) ou ENTERED_IN_ERROR. */
export async function closeItem(kind: MedicalKind, id: string, status: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('close_patient_medical_item', {
    p_kind: kind, p_item_id: id, p_status: status, p_reason: reason,
  })
  if (error) throw toServiceError(error)
}

export async function setNoneKnown(patientId: string, topic: MedicalTopic, none: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('set_patient_none_known', { p_patient_id: patientId, p_topic: topic, p_none: none })
  if (error) throw toServiceError(error)
}
