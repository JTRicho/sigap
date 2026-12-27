import type { SheetCare } from '@/modules/consultations/types'
import type { CareOrder } from '@/modules/hospitalization/types'
import type { MedicalSummary } from '../medicalTypes'
import type { Addendum, PrescribedItem, TimelineEvent } from '../timelineTypes'
import type { Patient, PatientContact } from '../types'

export type ExportFormat = 'PDF' | 'FHIR'
export type ExportReason = 'PATIENT_REQUEST' | 'TRANSFER' | 'SECOND_OPINION' | 'LEGAL' | 'OTHER'

export const EXPORT_FORMAT_LABELS: Record<ExportFormat, string> = { PDF: 'PDF', FHIR: 'Fichier d’échange (HL7 FHIR)' }
export const EXPORT_REASON_LABELS: Record<ExportReason, string> = {
  PATIENT_REQUEST: 'Demande du patient',
  TRANSFER: 'Transfert vers un autre établissement',
  SECOND_OPINION: 'Avis d’un confrère',
  LEGAL: 'Demande de la justice ou d’une autorité',
  OTHER: 'Autre',
}

/** Contenu détaillé rendu par patient_export_data : documents signés ou validés seulement. */
export interface ExportData {
  generated_at: string
  author: { id: string; name: string } | null
  organization: { id: string; name: string; address: string | null; phone: string | null; email: string | null }
  /** Permission → lisible partout, ou dans certains établissements seulement ; absente = non lisible. */
  access: Record<string, 'ALL' | 'SOME'>
  unsigned_consultations: number
  consultations: ExportConsultation[]
  prescriptions: ExportPrescription[]
  active_cares: ExportCare[]
  lab: ExportLabTest[]
  imaging: ExportImaging[]
  stays: ExportStay[]
  surgeries: ExportSurgery[]
}

export interface ExportConsultation {
  id: string; number: string; at: string; status: 'SIGNED' | 'ABANDONED'; doctor: string | null; doctor_id: string
  reason: string | null; history: string | null; notes: string | null; plan: string | null; follow_up_date: string | null; abandon_reason: string | null
  diagnoses: { id: string; label: string | null; code: string | null; system: string | null; type: string; notes: string | null }[]
  addenda: Addendum[]
  cares: ExportConsultationCare[]
}
/** Soin prescrit en consultation ; `done` : séances déjà faites. */
export type ExportConsultationCare = Pick<SheetCare,
  'id' | 'care_type' | 'label' | 'dose' | 'route' | 'instructions' | 'sessions_planned' | 'interval_hours' | 'starts_on' | 'status'
  | 'activated_at' | 'stopped_at' | 'stop_reason'>
  & { doctor: string | null; doctor_id: string; done: number; last_done_at: string | null }
export interface ExportPrescription {
  id: string; number: string; at: string; consultation_id: string; doctor: string | null; doctor_id: string; instructions: string | null
  items: (PrescribedItem & { id: string; atc_code: string | null })[]
}
export type ExportCare = Pick<CareOrder,
  'care_type' | 'label' | 'dose' | 'route' | 'instructions' | 'schedule_type' | 'daily_times' | 'interval_minutes'
  | 'as_needed_reason' | 'min_interval_minutes' | 'max_per_24h' | 'start_at' | 'end_at'>
  & { id: string; doctor: string | null; doctor_id: string; admission_number: string }
export interface ExportLabResult {
  id: string; name: string; loinc_code: string | null; value_numeric: number | null; value_text: string | null; unit: string | null
  reference_low: number | null; reference_high: number | null; reference_text: string | null; flag: string | null
}
export interface ExportLabTest {
  id: string; order_number: string; requested_at: string; name: string; loinc_code: string | null; collected_at: string | null
  validated_at: string; validator: string | null; validator_id: string | null; corrected: boolean; correction_reason: string | null
  comment: string | null; results: ExportLabResult[]
}
export interface ExportImaging {
  id: string; order_number: string; requested_at: string; name: string; modality: string; side: string | null
  performed_at: string | null; validated_at: string; validator: string | null; validator_id: string | null
  corrected: boolean; correction_reason: string | null
  technique: string | null; findings: string | null; conclusion: string | null; critical: boolean; files: number
}
export interface ExportStay {
  id: string; number: string; admitted_at: string; discharged_at: string | null; service: string | null; reason: string
  doctor: string | null; doctor_id: string | null
  discharge: {
    type: string; destination: string | null; died_at: string | null; final_diagnosis: string; summary: string | null
    follow_up: string | null; signed_at: string; addenda: Addendum[]
  } | null
}
export interface ExportSurgery {
  id: string; number: string; started_at: string; ended_at: string | null; name: string | null; indication: string
  aborted_reason: string | null; surgeon: string | null; surgeon_id: string | null
  report: {
    performed: string | null; findings: string | null; technique: string | null; complications: string | null
    specimens: string | null; orders: string | null; signed_at: string
  } | null
  addenda: Addendum[]
}

/** Tout ce qu'il faut pour fabriquer un export, quel que soit le format. */
export interface ExportSource {
  patient: Patient
  contact: PatientContact | null
  summary: MedicalSummary
  data: ExportData
  events: TimelineEvent[]
  /** Droit donné : dit si la personne peut lire une rubrique (sinon l'export l'écrit). */
  can: (permission: string) => boolean
}
