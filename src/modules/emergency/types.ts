import type { Database } from '@/core/supabase/database.types'
import type { AdmissionStatus, CareType, ProductSource } from '@/modules/hospitalization/types'
import type { Patient } from '@/modules/patients/types'

export type BoardRow = Database['public']['Functions']['emergency_board']['Returns'][number]
export type TriageLevel = Pick<Database['public']['Tables']['emergency_triage_levels']['Row'], 'level' | 'name' | 'max_wait_minutes' | 'description' | 'updated_at'>
export type TriageSign = Pick<Database['public']['Tables']['emergency_triage_signs']['Row'], 'id' | 'name' | 'level'> & { category: SignCategory }
export type SignSetting = TriageSign & { is_active: boolean; updated_at: string }

export type VisitStatus = 'WAITING' | 'IN_CARE' | 'ORIENTED'
export type ArrivalMode = 'WALK_IN' | 'AMBULANCE' | 'RESCUE' | 'POLICE' | 'REFERRED' | 'OTHER'
export type SignCategory = 'VITAL' | 'MEDICAL' | 'TRAUMA' | 'CHILD' | 'PREGNANCY' | 'LOCAL'
export type Consciousness = 'ALERT' | 'VOICE' | 'PAIN' | 'UNRESPONSIVE'

/** Ce que renvoient les écritures sur un passage. */
export interface VisitResult {
  id: string
  visit_number: string
  status: string
  patient_id: string
  updated_at: string
  /** Soins prescrits pas encore notés. */
  open_cares?: number
  consultation_id?: string
}

/** Passage visé et version lue à l'écran (renvoyée telle quelle à la base). */
export interface VisitVersion {
  id: string
  updatedAt: string
}

/** Constantes saisies au tri (absentes si non mesurées). */
export interface TriageVitals {
  temperature?: number
  heart_rate?: number
  respiratory_rate?: number
  systolic_bp?: number
  diastolic_bp?: number
  oxygen_saturation?: number
  weight?: number
  height?: number
}

/** Ce qui fait proposer un niveau. */
export interface TriageFindings {
  signIds: string[]
  consciousness: Consciousness | ''
  painScore: number | null
  vitals: TriageVitals | null
}

export interface TriageSuggestion {
  /** Vide : rien de saisi ne donne un niveau. */
  level: number | null
  reasons: { label: string; level: number }[]
}

export interface ArrivalFields {
  reason: string
  mode: ArrivalMode
  /** Vide : maintenant. */
  arrivedAt?: string
  accompaniedBy: string
}

// ---------------------------------------------------------------------------
// Dossier d'un passage
// ---------------------------------------------------------------------------
type Tables = Database['public']['Tables']
export type Outcome =
  | 'HOME' | 'HOSPITALIZED' | 'SURGERY' | 'MATERNITY' | 'TRANSFERRED' | 'AGAINST_ADVICE' | 'ABSCONDED' | 'DECEASED'
/** Suites décidées sans médecin des urgences. */
export type AnyOutcome = Outcome | 'LEFT_WITHOUT_BEING_SEEN' | 'REDIRECTED'
export type Visit = Omit<Tables['emergency_visits']['Row'], 'status' | 'outcome' | 'arrival_mode'> & {
  status: VisitStatus | 'CLOSED' | 'CANCELLED'
  outcome: AnyOutcome | null
  arrival_mode: ArrivalMode
}
export type Triage = Omit<Tables['emergency_triages']['Row'], 'suggestion' | 'consciousness'> & {
  suggestion: { label: string; level: number }[]
  consciousness: Consciousness | null
  authorName: string | null
}
export interface VisitConsultation {
  id: string
  consultation_number: string
  encounter_id: string
  status: 'DRAFT' | 'SIGNED' | 'ABANDONED'
  consultation_date: string
  doctor_id: string
  doctorName: string | null
}
export interface VisitRecord {
  visit: Visit
  patient: Patient
  registeredByName: string | null
  careStartedByName: string | null
  outcomeByName: string | null
  departedByName: string | null
  deathCorrectedByName: string | null
  cancelledByName: string | null
  admission: { id: string; admission_number: string; status: AdmissionStatus } | null
  /** Du plus récent au plus ancien. */
  triages: Triage[]
  consultations: VisitConsultation[]
}
export interface PastVisit {
  id: string
  visit_number: string
  status: Visit['status']
  outcome: AnyOutcome | null
  arrived_at: string
  reason: string
}

export type CareStatus = 'ORDERED' | 'DONE' | 'NOT_DONE' | 'CANCELLED' | 'ENTERED_IN_ERROR'
export type Care = Omit<Tables['emergency_cares']['Row'], 'care_type' | 'status' | 'verbal_status' | 'product_source'> & {
  care_type: CareType
  status: CareStatus
  verbal_status: 'PENDING' | 'CONFIRMED' | 'DISPUTED' | null
  product_source: ProductSource | null
  orderedByName: string | null
  performedByName: string | null
  products: { name: string; quantity: number }[]
}
/** Ordre oral que le médecin connecté doit confirmer. */
export interface PendingOrder {
  id: string
  visitId: string
  label: string
  performedAt: string
  patientName: string
}

export interface EmergencyBilling {
  status: 'TO_BILL' | 'WAIVER_PENDING' | 'DUE' | 'SETTLED' | 'NOTHING_DUE'
  unbilled_consultation: boolean
  unbilled_cares: number
  /** null : il reste à payer, mais la somme n'est pas montrée à cette personne (médecin-chef). */
  amount_due: number | null
  mismatched_cares: number
}
