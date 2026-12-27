import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
export type Pregnancy = Tables['pregnancies']['Row']
export type AntenatalVisitRow = Tables['antenatal_visits']['Row']
export type Delivery = Tables['deliveries']['Row']
export type Newborn = Tables['newborns']['Row']
export type DeliveryRoom = Tables['delivery_rooms']['Row']
export type MaternityAddendumRow = Tables['maternity_addenda']['Row']

export type PregnancyStatus = 'ONGOING' | 'DELIVERED' | 'ENDED' | 'TRANSFERRED' | 'CANCELLED'
export type DeliveryStatus = 'IN_LABOR' | 'DELIVERED' | 'CLOSED' | 'CANCELLED'
export type RiskLevel = 'LOW' | 'HIGH'
export type ScreeningResult = 'POSITIVE' | 'NEGATIVE' | 'NOT_DONE'
export type Presentation = 'CEPHALIC' | 'BREECH' | 'TRANSVERSE' | 'UNKNOWN'
export type UrineProtein = 'NEG' | 'TRACE' | '1+' | '2+' | '3+'
export type EndType = 'MISCARRIAGE' | 'TERMINATION' | 'ECTOPIC' | 'MATERNAL_DEATH' | 'OTHER'
export type CloseOutcome = 'ENDED' | 'TRANSFERRED'
export type DeliveryMode = 'VAGINAL' | 'ASSISTED' | 'CESAREAN'
export type PlaceOfBirth = 'FACILITY' | 'HOME' | 'EN_ROUTE' | 'OTHER_FACILITY'
export type Perineum = 'INTACT' | 'TEAR_1' | 'TEAR_2' | 'TEAR_3' | 'TEAR_4' | 'EPISIOTOMY'
export type CancelType = 'FALSE_LABOR' | 'ERROR' | 'REFERRED' | 'MATERNAL_DEATH'
export type DischargeDestination = 'HOME' | 'TRANSFER' | 'DECEASED'
export type NewbornOutcome = 'WITH_MOTHER' | 'TRANSFERRED' | 'DECEASED'
export type Sex = 'M' | 'F' | 'U'
export type BirthOutcome = 'LIVE_BIRTH' | 'STILLBIRTH'
export type StillbirthType = 'FRESH' | 'MACERATED' | 'UNKNOWN'
export type AddendumDocument = 'ANTENATAL_VISIT' | 'DELIVERY' | 'NEWBORN'

export interface PatientRef {
  id: string
  last_name: string
  first_name: string
  patient_number: string
  gender: string
  status: string
}

/** Grossesse en liste (tableau, fiche patient). */
export interface PregnancySummary {
  id: string
  pregnancy_number: string
  status: PregnancyStatus
  lmp_date: string | null
  expected_due_date: string | null
  risk_level: RiskLevel
  created_at: string
  referentName: string | null
  patient: PatientRef | null
  /** Prochain rendez-vous prévu à la dernière CPN. */
  nextVisitDate: string | null
  visitCount: number
}

/** Admission en salle de naissance en liste. */
export interface DeliverySummary {
  id: string
  delivery_number: string
  pregnancy_id: string
  status: DeliveryStatus
  admitted_at: string
  labor_started_at: string | null
  delivered_at: string | null
  delivery_mode: DeliveryMode | null
  roomName: string | null
  patient: PatientRef | null
  /** Repères de la grossesse à voir avant d'agir. */
  pregnancy: PregnancyFlags | null
}

export interface PregnancyFlags {
  lmp_date: string | null
  expected_due_date: string | null
  gravida: number | null
  parity: number | null
  risk_level: RiskLevel
  hiv_status: ScreeningResult | null
}

export type AntenatalVisit = AntenatalVisitRow & { author_name: string | null }
export type MaternityAddendum = MaternityAddendumRow & { author_name: string | null }
export type NewbornWithRecord = Newborn & { record: Pick<PatientRef, 'id' | 'patient_number' | 'last_name' | 'first_name'> | null; deathCorrectedByName?: string | null }

export interface PregnancyDetail {
  pregnancy: Pregnancy
  patient: PatientRef | null
  referentName: string | null
  endedByName: string | null
  visits: AntenatalVisit[]
  deliveries: DeliverySummary[]
  addenda: MaternityAddendum[]
}

export interface DeliveryDetail {
  delivery: Delivery
  pregnancy: Pick<Pregnancy, 'id' | 'pregnancy_number' | 'status' | 'lmp_date' | 'expected_due_date' | 'gravida' | 'parity'
    | 'risk_level' | 'risk_factors' | 'hiv_status' | 'hbsag_status' | 'syphilis_status'> | null
  patient: PatientRef | null
  roomName: string | null
  admittedByName: string | null
  deliveredByName: string | null
  deathCorrectedByName: string | null
  newborns: NewbornWithRecord[]
  addenda: MaternityAddendum[]
}

export interface StaffMember {
  user_id: string
  display_name: string
}

export interface Caesarean {
  surgery_id: string
  surgery_number: string
  status: string
  patient_in_room_at: string | null
}

/** État du forfait d'accouchement (delivery_billing) : la maternité ne lit pas les factures. */
export interface DeliveryBilling {
  status: 'NOT_BILLABLE' | 'NOT_BILLED' | 'DUE' | 'WAIVER_PENDING' | 'PAID' | 'WAIVED'
  invoice_number: string | null
  /** WAIVED : dispense totale (sinon une partie a été payée). */
  waived_in_full?: boolean
}

/** Liste du personnel : référent (suivi de grossesse) ou accoucheur (enregistrer une naissance). */
export type StaffPermission = 'maternity.follow_pregnancy' | 'maternity.record_delivery'
