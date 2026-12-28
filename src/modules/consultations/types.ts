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
  /** Contrôle fait à la signature (absent avant, ou sans médicament). */
  safety: { alerts: SafetyAlert[]; override_reason: string | null } | null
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
  /** Repère de la ligne à l'écran : le champ garde sa recherche quand une autre ligne est retirée. */
  key: string
  diagnosisId: string
  code: string
  name: string
  freeText: string
  /** Texte tapé mais pas encore choisi : il empêche d'enregistrer, sinon il serait perdu. */
  pending: string
}

/** Ligne d'ordonnance dans le formulaire. */
export interface ItemInput {
  key: string
  medicationId: string
  /** Nom du médicament choisi. */
  name: string
  freeText: string
  pending: string
  dosage: string
  frequency: string
  route: string
  duration: string
  quantity: string
  instructions: string
}

/** Soin prévu, dans le formulaire. */
export interface CareInput {
  key: string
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

let lastKey = 0
const nextKey = () => `l${++lastKey}`
export const newDiagnosis = (): DiagnosisInput => ({ key: nextKey(), diagnosisId: '', code: '', name: '', freeText: '', pending: '' })
export const newItem = (): ItemInput => ({
  key: nextKey(), medicationId: '', name: '', freeText: '', pending: '',
  dosage: '', frequency: '', route: '', duration: '', quantity: '', instructions: '',
})
export const newCare = (): CareInput => ({ key: nextKey(), what: NO_CARE, instructions: '', sessions: '1', interval: '', startsOn: '' })

/** Une alerte du contrôle de l'ordonnance (check_prescription). */
export interface SafetyAlert {
  /** PATIENT : ce que le contrôle n'a pas pu lire dans le dossier. */
  kind: 'ITEM' | 'CARE' | 'PATIENT'
  /** Rang de la ligne envoyée, à partir de 1 (0 pour PATIENT). */
  index: number
  rule: string
  type: 'ALLERGY' | 'PREGNANCY' | 'CHILDBEARING' | 'AGE' | 'CONDITION' | 'INTERACTION' | 'DUPLICATE' | 'UNKNOWN'
  severity: 'STRONG' | 'CAUTION' | 'UNKNOWN'
  message: string
  source: string | null
}
export interface SafetyCheck {
  alerts: SafetyAlert[]
  /** Preuve que ces alertes ont été lues, renvoyée à la signature. */
  fingerprint: string
}

/** Une ordonnance signée du patient, pour l'historique et le renouvellement. */
export interface PastPrescription {
  id: string
  consultation_id: string
  prescription_number: string | null
  prescription_date: string | null
  instructions: string | null
  prescriberName: string | null
  items: (PrescriptionItemRow & { medication: Pick<Medication, 'name' | 'form' | 'strength' | 'is_active'> | null })[]
}

/** Consultations lues pour l'encadré du dossier du patient. */
export const PATIENT_CONSULTATIONS_LIMIT = 50
