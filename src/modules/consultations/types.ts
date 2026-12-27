import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
export type Consultation = Tables['consultations']['Row']
export type Diagnosis = Tables['diagnoses']['Row']
export type Medication = Tables['medications']['Row']
export type ConsultationDiagnosisRow = Tables['consultation_diagnoses']['Row']
export type PrescriptionRow = Tables['prescriptions']['Row']
export type PrescriptionItemRow = Tables['prescription_items']['Row']
export type AddendumRow = Tables['consultation_addenda']['Row']
export type Addendum = AddendumRow & { author_name: string | null }

export type ConsultationDiagnosis = ConsultationDiagnosisRow & {
  diagnosis: Pick<Diagnosis, 'code' | 'name'> | null
}
export type PrescriptionItem = PrescriptionItemRow & {
  medication: Pick<Medication, 'code' | 'name' | 'form' | 'strength'> | null
}
export type Prescription = PrescriptionRow & { items: PrescriptionItem[] }

/** État d'une consultation, tel qu'on le montre dans les listes. */
export const STATUS_LABELS: Record<string, string> = { DRAFT: 'Brouillon', SIGNED: 'Signée', ABANDONED: 'Abandonnée' }

/** Une consultation avec ce qu'il faut pour l'afficher ou la modifier. */
export interface ConsultationDetail {
  consultation: Consultation
  doctorName: string | null
  signerName: string | null
  diagnoses: ConsultationDiagnosis[]
  prescription: Prescription | null
  addenda: Addendum[]
}

/** Une consultation de l'historique d'un patient. */
export interface PatientConsultation {
  id: string
  consultation_number: string
  consultation_date: string
  status: string
  reason: string | null
  abandon_reason: string | null
  doctorName: string | null
  primaryDiagnosis: string | null
  otherDiagnoses: string[]
}

/** Une consultation de la liste du jour. */
export type ConsultationSummary = Pick<
  Consultation,
  'id' | 'consultation_number' | 'status' | 'consultation_date' | 'reason' | 'doctor_id' | 'patient_id'
> & {
  doctor: { display_name: string } | null
  patient: { last_name: string; first_name: string; patient_number: string } | null
}

/** Ligne de diagnostic dans le formulaire : choisi dans la liste OU écrit en clair. */
export interface DiagnosisInput {
  diagnosisId: string
  freeText: string
}

/** Ligne d'ordonnance dans le formulaire. */
export interface ItemInput {
  medicationId: string
  freeText: string
  dosage: string
  frequency: string
  route: string
  duration: string
  quantity: string
  instructions: string
}

export interface ConsultationFormValues {
  reason: string
  clinicalNotes: string
  treatmentPlan: string
  followUpDate: string
  primary: DiagnosisInput
  secondary: DiagnosisInput[]
  items: ItemInput[]
  prescriptionInstructions: string
}

/** Valeur spéciale des listes déroulantes : « écrire en clair ». */
export const FREE_TEXT = '__free'

export const EMPTY_DIAGNOSIS: DiagnosisInput = { diagnosisId: '', freeText: '' }
export const EMPTY_ITEM: ItemInput = {
  medicationId: '', freeText: '', dosage: '', frequency: '', route: '', duration: '', quantity: '', instructions: '',
}

/** Consultations lues pour l'encadré du dossier du patient. */
export const PATIENT_CONSULTATIONS_LIMIT = 50
