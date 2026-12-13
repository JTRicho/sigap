import { toServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { getSupabase } from '@/core/supabase/client'
import type {
  Consultation, ConsultationDetail, ConsultationDiagnosis, ConsultationSummary, Diagnosis, Medication, Prescription,
} from '../types'

/** Ouvre (ou rend) la consultation de la venue du ticket. */
export async function startConsultation(ticketId: string): Promise<Consultation> {
  const { data, error } = await getSupabase().rpc('start_consultation', { p_ticket_id: ticketId })
  if (error) throw toServiceError(error)
  return data
}

export async function getConsultation(id: string): Promise<ConsultationDetail | null> {
  const supabase = getSupabase()
  const [consultation, diagnoses, prescription] = await Promise.all([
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
  ])
  if (consultation.error) throw toServiceError(consultation.error)
  if (diagnoses.error) throw toServiceError(diagnoses.error)
  if (prescription.error) throw toServiceError(prescription.error)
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
  }
}

/** Consultations du jour (heure du Bénin) dans l'établissement. */
export async function listToday(facilityId: string): Promise<ConsultationSummary[]> {
  const { data, error } = await getSupabase()
    .from('consultations')
    .select('id, consultation_number, status, consultation_date, reason, doctor_id, patient_id, '
      + 'doctor:profiles!consultations_doctor_id_fkey(display_name), patient:patients(last_name, first_name, patient_number)')
    .eq('facility_id', facilityId)
    .gte('consultation_date', `${todayIso()}T00:00:00+01:00`)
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
  clinicalNotes: string | null
  treatmentPlan: string | null
  followUpDate: string | null
  diagnoses: Record<string, string>[]
  items: Record<string, string>[]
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
    p_prescription_instructions: payload.prescriptionInstructions ?? undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function signConsultation(id: string, expectedUpdatedAt: string, completeTicketId?: string): Promise<Consultation> {
  const { data, error } = await getSupabase().rpc('sign_consultation', {
    p_consultation_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_complete_ticket_id: completeTicketId,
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
    .from('consultations').select('id, status').eq('encounter_id', encounterId).maybeSingle()
  if (error) throw toServiceError(error)
  return data
}
