import type { Database } from '@/core/supabase/database.types'
import { NO_CARE, type CareWhat } from '@/modules/hospitalization/components/careDisplay'
import type { CareType, ProductSource } from '@/modules/hospitalization/types'

type Tables = Database['public']['Tables']
export type Consultation = Tables['consultations']['Row']
export type Diagnosis = Tables['diagnoses']['Row']
export type Medication = Tables['medications']['Row']
export type ConsultationDiagnosisRow = Tables['consultation_diagnoses']['Row']
export type PrescriptionRow = Tables['prescriptions']['Row']
export type PrescriptionItemRow = Tables['prescription_items']['Row']
export type AddendumRow = Tables['consultation_addenda']['Row']
/** Soin prévu par le médecin ; il part dans la feuille de soins à la signature. */
export type ConsultationCare = Omit<Tables['consultation_cares']['Row'], 'care_type' | 'status'> & {
  care_type: CareType
  status: 'PLANNED' | 'ACTIVE' | 'STOPPED'
}
export type CareSession = Omit<Tables['consultation_care_sessions']['Row'], 'outcome' | 'status' | 'product_source'> & {
  outcome: 'DONE' | 'NOT_DONE'
  status: 'RECORDED' | 'ENTERED_IN_ERROR'
  product_source: ProductSource | null
  performerName: string | null
}
/** Un soin de la feuille de soins d'un patient, avec ses séances. */
export type SheetCare = ConsultationCare & {
  orderedByName: string | null
  stoppedByName: string | null
  sessions: CareSession[]
}
/** Un soin qui reste à faire, tous patients confondus. */
export type CareBoardRow = Omit<Database['public']['Functions']['consultation_care_board']['Returns'][number],
  'care_type' | 'product_id' | 'dose' | 'route' | 'instructions' | 'interval_hours' | 'last_done_at' | 'phone' | 'ward_name' | 'last_not_done_at' | 'last_not_done_reason'> & {
  care_type: CareType
  product_id: string | null
  dose: string | null
  route: string | null
  instructions: string | null
  interval_hours: number | null
  last_done_at: string | null
  last_not_done_at: string | null
  last_not_done_reason: string | null
  phone: string | null
  /** Service où le patient est hospitalisé, sinon null. */
  ward_name: string | null
}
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
  cares: ConsultationCare[]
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

/** Soin prévu, dans le formulaire. */
export interface CareInput {
  what: CareWhat
  instructions: string
  /** Nombre de fois. */
  sessions: string
  /** Heures entre deux séances ; vide pour un soin fait une fois. */
  interval: string
  /** Jour de la première séance ; vide : dès la signature. */
  startsOn: string
}

export interface ConsultationFormValues {
  reason: string
  historyOfIllness: string
  clinicalNotes: string
  treatmentPlan: string
  followUpDate: string
  primary: DiagnosisInput
  secondary: DiagnosisInput[]
  cares: CareInput[]
  items: ItemInput[]
  prescriptionInstructions: string
}

/** Valeur spéciale des listes déroulantes : « écrire en clair ». */
export const FREE_TEXT = '__free'

export const EMPTY_DIAGNOSIS: DiagnosisInput = { diagnosisId: '', freeText: '' }
export const EMPTY_CARE: CareInput = { what: NO_CARE, instructions: '', sessions: '1', interval: '', startsOn: '' }
export const EMPTY_ITEM: ItemInput = {
  medicationId: '', freeText: '', dosage: '', frequency: '', route: '', duration: '', quantity: '', instructions: '',
}

/** Consultations lues pour l'encadré du dossier du patient. */
export const PATIENT_CONSULTATIONS_LIMIT = 50
