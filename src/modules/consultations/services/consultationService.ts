import { toServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { getSupabase } from '@/core/supabase/client'
import type {
  Addendum, AddendumRow, Consultation, ConsultationCare, ConsultationDetail, ConsultationDiagnosis, ConsultationSummary, Diagnosis,
  Medication, PastPrescription, PatientConsultation, Prescription, SafetyCheck,
} from '../types'
import { PATIENT_CONSULTATIONS_LIMIT } from '../types'

/** Ouvre (ou rend) la consultation de la venue du ticket. */
export async function startConsultation(ticketId: string): Promise<Consultation> {
  const { data, error } = await getSupabase().rpc('start_consultation', { p_ticket_id: ticketId })
  if (error) throw toServiceError(error)
  return data
}

export async function getConsultation(id: string): Promise<ConsultationDetail | null> {
  const supabase = getSupabase()
  const [consultation, diagnoses, prescription, addenda, cares, safety] = await Promise.all([
    supabase
      .from('consultations')
      .select('*, doctor:profiles!consultations_doctor_id_fkey(display_name), signer:profiles!consultations_signed_by_fkey(display_name)')
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('consultation_diagnoses')
      .select('*, diagnosis:diagnoses(code, name)')
      .eq('consultation_id', id)
      .order('position'),
    supabase
      .from('prescriptions')
      .select('*, items:prescription_items(*, medication:medications(code, name, form, strength))')
      .eq('consultation_id', id)
      .order('line_number', { referencedTable: 'prescription_items' })
      .maybeSingle(),
    supabase
      .from('consultation_addenda')
      .select('*, author:profiles!consultation_addenda_author_id_fkey(display_name)')
      .eq('consultation_id', id)
      .order('created_at'),
    supabase.from('consultation_cares').select('*').eq('consultation_id', id).order('position'),
    supabase.from('prescription_safety_checks').select('alerts, override_reason').eq('consultation_id', id).maybeSingle(),
  ])
  if (consultation.error) throw toServiceError(consultation.error)
  if (diagnoses.error) throw toServiceError(diagnoses.error)
  if (prescription.error) throw toServiceError(prescription.error)
  if (addenda.error) throw toServiceError(addenda.error)
  if (cares.error) throw toServiceError(cares.error)
  if (safety.error) throw toServiceError(safety.error)
  if (!consultation.data) return null
  const { doctor, signer, ...row } = consultation.data as Consultation & {
    doctor: { display_name: string } | null
    signer: { display_name: string } | null
  }
  return {
    consultation: row,
    doctorName: doctor?.display_name ?? null,
    signerName: signer?.display_name ?? null,
    diagnoses: diagnoses.data as ConsultationDiagnosis[],
    prescription: (prescription.data as Prescription | null) ?? null,
    cares: cares.data as ConsultationCare[],
    safety: safety.data as ConsultationDetail['safety'],
    addenda: (addenda.data as (AddendumRow & { author: { display_name: string } | null })[]).map(
      ({ author, ...row }): Addendum => ({ ...row, author_name: author?.display_name ?? null }),
    ),
  }
}

/** Consultations du jour (heure du Bénin) dans l'établissement, ou celles d'un seul médecin. */
export async function listToday(facilityId: string, doctorId?: string): Promise<ConsultationSummary[]> {
  let query = getSupabase()
    .from('consultations')
    .select('id, consultation_number, status, consultation_date, reason, doctor_id, patient_id, '
      + 'doctor:profiles!consultations_doctor_id_fkey(display_name), patient:patients(last_name, first_name, patient_number)')
    .eq('facility_id', facilityId)
    .gte('consultation_date', `${todayIso()}T00:00:00+01:00`)
  if (doctorId) query = query.eq('doctor_id', doctorId)
  const { data, error } = await query
    .order('consultation_date', { ascending: false })
    .limit(100)
  if (error) throw toServiceError(error)
  return data as unknown as ConsultationSummary[]
}

export async function listDiagnoses(): Promise<Diagnosis[]> {
  const { data, error } = await getSupabase().from('diagnoses').select('*').eq('is_active', true).order('code')
  if (error) throw toServiceError(error)
  return data
}

export async function listMedications(): Promise<Medication[]> {
  const { data, error } = await getSupabase().from('medications').select('*').eq('is_active', true).order('name')
  if (error) throw toServiceError(error)
  return data
}

/** Données prêtes pour save_consultation_draft (voir consultationForm.ts). */
export interface DraftPayload {
  reason: string | null
  historyOfIllness: string | null
  clinicalNotes: string | null
  treatmentPlan: string | null
  followUpDate: string | null
  diagnoses: Record<string, string>[]
  items: Record<string, string>[]
  cares: Record<string, string | number>[]
  prescriptionInstructions: string | null
}

/**
 * Enregistre tout le brouillon. `expectedUpdatedAt` est la valeur reçue de la base, renvoyée
 * telle quelle (précise à la microseconde : jamais repassée par un Date JavaScript).
 */
export async function saveDraft(id: string, expectedUpdatedAt: string, payload: DraftPayload): Promise<Consultation> {
  const { data, error } = await getSupabase().rpc('save_consultation_draft', {
    p_consultation_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_reason: payload.reason ?? undefined,
    p_clinical_notes: payload.clinicalNotes ?? undefined,
    p_treatment_plan: payload.treatmentPlan ?? undefined,
    p_follow_up_date: payload.followUpDate ?? undefined,
    p_diagnoses: payload.diagnoses,
    p_items: payload.items,
    // Texte vide : efface. (Absent voudrait dire « ne change pas ».)
    p_history_of_illness: payload.historyOfIllness ?? '',
    p_cares: payload.cares,
    p_prescription_instructions: payload.prescriptionInstructions ?? undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Contre-indications de la saisie en cours ; rien n'est enregistré. */
export async function checkPrescription(id: string, payload: Pick<DraftPayload, 'items' | 'cares' | 'diagnoses'>): Promise<SafetyCheck> {
  const { data, error } = await getSupabase().rpc('check_prescription', {
    p_consultation_id: id, p_items: payload.items, p_cares: payload.cares, p_diagnoses: payload.diagnoses,
  })
  if (error) throw toServiceError(error)
  return data as unknown as SafetyCheck
}

/** Ordonnances signées d'un patient, les plus récentes d'abord. */
export async function listPastPrescriptions(patientId: string): Promise<PastPrescription[]> {
  const { data, error } = await getSupabase()
    .from('prescriptions')
    .select('id, consultation_id, prescription_number, prescription_date, instructions, '
      + 'prescriber:profiles!prescriptions_prescriber_id_fkey(display_name), '
      + 'items:prescription_items(*, medication:medications(name, form, strength, is_active))')
    .eq('patient_id', patientId)
    .eq('status', 'SIGNED')
    .order('prescription_date', { ascending: false })
    .order('line_number', { referencedTable: 'prescription_items' })
    .limit(50)
  if (error) throw toServiceError(error)
  type Row = Omit<PastPrescription, 'prescriberName'> & { prescriber: { display_name: string } | null }
  return (data as unknown as Row[]).map(({ prescriber, ...row }) => ({ ...row, prescriberName: prescriber?.display_name ?? null }))
}

/** Raison de prescrire malgré une alerte forte, avec la preuve des alertes lues. */
export interface SafetyOverride {
  reason: string
  fingerprint: string
}

export async function signConsultation(
  id: string, expectedUpdatedAt: string, completeTicketId?: string, override?: SafetyOverride,
): Promise<Consultation> {
  const { data, error } = await getSupabase().rpc('sign_consultation', {
    p_consultation_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_complete_ticket_id: completeTicketId,
    p_safety_reason: override?.reason,
    p_safety_fingerprint: override?.fingerprint,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Ce que devient le patient : sa venue se termine, ou il revient dans la file. */
export type AbandonNext = 'END' | 'REQUEUE'

export async function abandonConsultation(id: string, expectedUpdatedAt: string, reason: string, next: AbandonNext): Promise<Consultation> {
  const { data, error } = await getSupabase().rpc('abandon_consultation', {
    p_consultation_id: id, p_expected_updated_at: expectedUpdatedAt, p_reason: reason, p_next: next,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function takeOver(id: string, reason: string): Promise<Consultation> {
  const { data, error } = await getSupabase().rpc('take_over_consultation', { p_consultation_id: id, p_reason: reason })
  if (error) throw toServiceError(error)
  return data
}

/** Consultation d'une venue (pour reprendre le brouillon d'un confrère depuis la file). */
export async function findByEncounter(encounterId: string): Promise<Pick<Consultation, 'id' | 'status'> | null> {
  const { data, error } = await getSupabase()
    .from('consultations').select('id, status').eq('encounter_id', encounterId).neq('status', 'ABANDONED').maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

/** Historique des consultations d'un patient (les plus récentes d'abord). */
export async function listForPatient(patientId: string, limit = PATIENT_CONSULTATIONS_LIMIT): Promise<PatientConsultation[]> {
  const { data, error } = await getSupabase()
    .from('consultations')
    .select('id, consultation_number, consultation_date, status, reason, abandon_reason, '
      + 'doctor:profiles!consultations_doctor_id_fkey(display_name), '
      + 'diagnoses:consultation_diagnoses(diagnosis_type, free_text, diagnosis:diagnoses(code, name))')
    .eq('patient_id', patientId)
    .order('consultation_date', { ascending: false })
    .limit(limit)
  if (error) throw toServiceError(error)
  type Row = Omit<PatientConsultation, 'doctorName' | 'primaryDiagnosis' | 'otherDiagnoses'> & {
    doctor: { display_name: string } | null
    diagnoses: { diagnosis_type: string; free_text: string | null; diagnosis: { code: string; name: string } | null }[]
  }
  return (data as unknown as Row[]).map(({ doctor, diagnoses, ...row }) => {
    const label = (d: Row['diagnoses'][number]) => (d.diagnosis ? `${d.diagnosis.code} — ${d.diagnosis.name}` : d.free_text ?? '')
    const primary = diagnoses.find((d) => d.diagnosis_type === 'PRIMARY')
    return {
      ...row,
      doctorName: doctor?.display_name ?? null,
      primaryDiagnosis: primary ? label(primary) : null,
      otherDiagnoses: diagnoses.filter((d) => d !== primary).map(label),
    }
  })
}

export async function addAddendum(id: string, content: string): Promise<AddendumRow> {
  const { data, error } = await getSupabase().rpc('add_consultation_addendum', { p_consultation_id: id, p_content: content })
  if (error) throw toServiceError(error)
  return data
}
