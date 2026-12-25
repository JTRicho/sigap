import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
type Functions = Database['public']['Functions']
export type Admission = Tables['admissions']['Row']

export type AdmissionStatus = 'REQUESTED' | 'ADMITTED' | 'DISCHARGE_ORDERED' | 'DISCHARGED' | 'CANCELLED'
export type AdmissionType = 'SCHEDULED' | 'URGENT'
export type RoomType = 'WARD' | 'DOUBLE' | 'PRIVATE' | 'VIP' | 'INTENSIVE_CARE'
export type BedStatus = 'AVAILABLE' | 'CLEANING' | 'MAINTENANCE' | 'OUT_OF_SERVICE'
export type Occupancy = BedStatus | 'OCCUPIED' | 'RESERVED'

type Nullable<T, K extends keyof T> = Omit<T, K> & { [P in K]: T[P] | null }

/** Un lit du tableau (le générateur de types ne sait pas que ces colonnes peuvent être vides). */
export type BedRow = Nullable<Omit<Functions['bed_board']['Returns'][number], 'occupancy'> & { occupancy: Occupancy },
  'bed_status_reason' | 'room_floor' | 'admission_id' | 'admission_number' | 'admission_status' | 'occupied_since'
  | 'admitted_at' | 'expected_discharge_date' | 'attending_doctor_name' | 'patient_id' | 'patient_number'
  | 'patient_last_name' | 'patient_first_name' | 'patient_middle_name' | 'patient_gender' | 'patient_birth_date'>

/** Demande en attente d'un lit, sans le motif (l'aide-soignant s'en sert aussi). */
export type WaitingRow = Nullable<Functions['admissions_waiting']['Returns'][number], 'reserved_bed_id' | 'reserved_bed_code' | 'patient_middle_name'>

export interface Option {
  id: string
  name: string
}

export interface AdmissionSummary {
  id: string
  admission_number: string
  status: AdmissionStatus
  requested_at: string
  admitted_at: string | null
  discharged_at: string | null
  serviceName: string
}

export interface BedStay {
  id: string
  start_at: string
  end_at: string | null
  status: 'ACTIVE' | 'ENDED' | 'CANCELLED'
  reason: string | null
  cancel_reason: string | null
  created_at: string
  room_type: RoomType
  bedCode: string
  roomName: string
  serviceName: string
  assignedByName: string | null
}

export interface AdmissionDetail {
  admission: Admission
  patient: {
    id: string
    last_name: string
    first_name: string
    middle_name: string | null
    patient_number: string
    gender: string
    birth_date: string
    birth_date_is_estimated: boolean
    status: string
    phone: string | null
  } | null
  /** Pour l'en-tête du compte rendu imprimé. */
  facility: { name: string; address: string | null; phone: string | null } | null
  serviceName: string
  /** Lit réservé pendant l'attente. */
  reservedBedCode: string | null
  doctorName: string | null
  requesterName: string | null
  cancelledByName: string | null
  /** Occupations, de la plus récente à la plus ancienne. */
  beds: BedStay[]
}

/** D'où vient la demande : consultation (sa venue), intervention ou accouchement. */
export interface AdmissionOrigin {
  encounterId?: string
  surgeryId?: string
  deliveryId?: string
}

/** Une saisie d'allergies ; les précédentes restent lisibles. */
export interface AllergyEntry {
  text: string
  at: string
  by: string | null
}

export type DischargeType = 'HOME' | 'TRANSFERRED' | 'AGAINST_ADVICE' | 'ABSCONDED' | 'DECEASED'

/** Visite d'un médecin, avec le nom de l'auteur. */
export type Visit = Tables['inpatient_visits']['Row'] & { authorName: string | null }
/** Transmission d'une équipe à l'autre. */
export type NursingNote = Tables['nursing_notes']['Row'] & { authorName: string | null }
export interface DischargeAddendum {
  id: string
  content: string
  created_at: string
  authorName: string | null
}
export type Discharge = Omit<Tables['discharges']['Row'], 'discharge_type'> & {
  discharge_type: DischargeType
  doctorName: string | null
  revokedByName: string | null
  addenda: DischargeAddendum[]
}

/** Ce qui s'écrit pendant le séjour, du plus récent au plus ancien. */
export interface StayRecord {
  visits: Visit[]
  notes: NursingNote[]
  discharges: Discharge[]
}

export type CareType = 'MEDICATION' | 'INFUSION' | 'DRESSING' | 'MONITORING' | 'HYGIENE' | 'OTHER'
export type ScheduleType = 'ONCE' | 'DAILY_TIMES' | 'INTERVAL' | 'AS_NEEDED'
export type ProductSource = 'PHARMACY' | 'WARD_STOCK' | 'OPENED_CONTAINER' | 'PATIENT' | 'OUTSIDE'

/** Une ligne du plan de soins : une heure prévue, un soin noté, ou un soin « si besoin » disponible. */
export type CarePlanRow = Nullable<
  Omit<Functions['care_plan']['Returns'][number], 'care_type' | 'schedule_type' | 'outcome' | 'product_source' | 'given_products'>
  & { outcome: 'DONE' | 'NOT_DONE'; product_source: ProductSource; given_products: { name: string; quantity: number; batch_number: string }[] },
  'allergies' | 'room_code' | 'bed_code' | 'product_id' | 'product_name' | 'dose' | 'route' | 'instructions' | 'as_needed_reason'
  | 'min_interval_minutes' | 'max_per_24h' | 'planned_at' | 'performance_id' | 'outcome' | 'performed_at' | 'performed_by'
  | 'performer_name' | 'not_done_reason' | 'dose_given' | 'result' | 'product_source' | 'given_products' | 'note' | 'override_reason'
  | 'earlier_not_done_reason' | 'performance_updated_at' | 'last_done_at' | 'patient_middle_name' | 'patient_gender' | 'patient_birth_date'
> & { care_type: CareType; schedule_type: ScheduleType }

/** Prescription de soin, active, arrêtée ou signalée erronée. */
export type CareOrder = Omit<Tables['care_orders']['Row'], 'care_type' | 'schedule_type' | 'status'> & {
  care_type: CareType
  schedule_type: ScheduleType
  status: 'ACTIVE' | 'STOPPED' | 'ENTERED_IN_ERROR'
  prescriberName: string | null
  stoppedByName: string | null
}

export type UnlinkedAdministration = Nullable<Functions['unlinked_administrations']['Returns'][number], 'note'>

export type BedType = 'STANDARD' | 'PEDIATRIC' | 'INTENSIVE'
export type Bed = Tables['beds']['Row']
/** Chambre avec ses lits, pour l'administrateur (sans les patients). */
export type RoomDetail = Tables['rooms']['Row'] & { serviceName: string; beds: Bed[] }

/** Où en est le paiement d'un séjour. */
export interface StayBilling {
  status: 'TO_BILL' | 'WAIVER_PENDING' | 'DUE' | 'SETTLED' | 'NOTHING_DUE'
  total_nights: number
  unbilled_nights: number
  unbilled_cares: number
  /** null : il reste à payer, mais la somme n'est pas montrée à cette personne (médecin-chef). */
  amount_due: number | null
  mismatched_nights: number
  mismatched_cares: number
}
