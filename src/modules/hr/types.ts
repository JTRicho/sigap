import type { Database } from '@/core/supabase/database.types'
import type { PaymentMethod, PaymentStatus } from '@/modules/treasury/types'

type Tables = Database['public']['Tables']

export type PositionCategory = 'WORKER' | 'SUPERVISOR' | 'EXECUTIVE'
export type ContractType = 'PERMANENT' | 'FIXED_TERM' | 'INTERNSHIP' | 'SESSIONAL'
/** Salarié : bulletin de paie. Prestataire : facture en fin de mois. */
export type PayProfile = 'EMPLOYEE' | 'PROVIDER'
export type ContractStatus = 'TO_VALIDATE' | 'ACTIVE' | 'ENDED' | 'REFUSED' | 'CANCELLED'
export type TermStatus = 'TO_VALIDATE' | 'ACTIVE' | 'REFUSED' | 'CANCELLED'
export type DepartureReason = 'RESIGNATION' | 'DISMISSAL' | 'END_OF_CONTRACT' | 'RETIREMENT' | 'MUTUAL' | 'DEATH' | 'NO_SHOW' | 'OTHER'
export type MaritalStatus = 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED'
export type QualificationKind = 'DIPLOMA' | 'LICENSE' | 'CERTIFICATE'
export type HistoryEvent = 'HIRED' | 'HIRE_DATE' | 'ASSIGNMENT' | 'DEPARTURE' | 'DEPARTURE_CANCELLED' | 'RETURN' | 'ACCOUNT_LINKED' | 'ACCOUNT_UNLINKED'
export type AlertCode =
  | 'CONTRACT_EXPIRED' | 'CONTRACT_ENDING' | 'TRIAL_ENDING' | 'NO_CONTRACT' | 'CONTRACT_PENDING' | 'PROPOSAL_REFUSED' | 'QUALIFICATION_EXPIRED' | 'QUALIFICATION_ENDING'
  | 'LICENSE_MISSING' | 'CNSS_MISSING' | 'TAX_ID_MISSING' | 'BELOW_MINIMUM_WAGE' | 'MANAGER_LEFT' | 'ACCOUNT_OPEN'

export interface Position extends Omit<Tables['positions']['Row'], 'category'> {
  category: PositionCategory
}
export type AllowanceType = Tables['allowance_types']['Row']

/** Une ligne de l'annuaire : rien de personnel. */
export interface DirectoryRow {
  employee_id: string
  last_name: string
  first_name: string
  position_name: string
  service_name: string | null
  work_phone: string | null
  work_email: string | null
  manager_name: string | null
}

/** Une ligne de la liste du personnel ; le salaire n'arrive qu'à qui peut le lire. */
export interface StaffRow {
  employee_id: string
  employee_number: string
  pay_profile: PayProfile
  last_name: string
  first_name: string
  position_name: string
  category: PositionCategory
  service_name: string | null
  manager_name: string | null
  has_account: boolean
  hire_date: string
  departure_date: string | null
  is_gone: boolean
  contract_id: string | null
  contract_type: ContractType | null
  contract_end_date: string | null
  base_salary: number | null
  has_pending_term: boolean
}

export interface Employee extends Omit<Tables['employees']['Row'], 'sex' | 'pay_profile' | 'marital_status' | 'departure_reason' | 'accounting_id'> {
  pay_profile: PayProfile
  sex: 'M' | 'F'
  marital_status: MaritalStatus | null
  departure_reason: DepartureReason | null
  account_name: string | null
}

export interface HistoryRow extends Omit<Tables['employee_history']['Row'], 'event'> {
  event: HistoryEvent
  position_name: string | null
  service_name: string | null
  manager_name: string | null
  /** Compte relié ou détaché. */
  account_name: string | null
  created_by_name: string | null
}

export interface Qualification extends Omit<Tables['employee_qualifications']['Row'], 'kind'> {
  kind: QualificationKind
}

export interface Allowance {
  allowance_type_id: string
  name: string
  amount: number
}

export interface Term extends Omit<Tables['contract_terms']['Row'], 'status'> {
  status: TermStatus
  allowances: Allowance[]
  recorded_by_name: string | null
  decided_by_name: string | null
  cancelled_by_name: string | null
}

export interface Contract extends Omit<Tables['employment_contracts']['Row'], 'contract_type' | 'pay_profile' | 'status'> {
  contract_type: ContractType
  pay_profile: PayProfile
  status: ContractStatus
  /** De la plus ancienne à la plus récente. */
  terms: Term[]
}

/** Contrat ou changement de salaire qui attend une réponse. */
export interface Proposal {
  term_id: string
  contract_id: string
  contract_number: string
  employee_id: string
  employee_number: string
  employee_name: string
  position_name: string
  contract_type: ContractType
  pay_profile: PayProfile
  start_date: string
  end_date: string | null
  trial_end_date: string | null
  term_number: number
  effective_date: string
  base_salary: number
  weekly_hours: number | null
  allowances: { name: string; amount: number }[]
  reason: string | null
  previous_type: ContractType | null
  previous_salary: number | null
  previous_allowances: number | null
  recorded_by: string | null
  recorded_by_name: string | null
  recorded_at: string
  /** Le contrat de la personne connectée : elle n'en décide pas. */
  is_mine: boolean
  below_minimum: boolean
}

export interface Alert {
  code: AlertCode
  employee_id: string
  employee_number: string
  employee_name: string
  due_date: string | null
  detail: string | null
}

export interface Account {
  profile_id: string
  display_name: string
  username: string
}

/** Champs d'un dossier tels que tapés à l'écran. */
export interface IdentityDraft {
  pay_profile: string
  last_name: string
  first_name: string
  sex: string
  birth_date: string
  birth_place: string
  nationality: string
  marital_status: string
  dependent_children: string
  work_phone: string
  work_email: string
  personal_phone: string
  personal_email: string
  address: string
  national_id: string
  cnss_number: string
  tax_id: string
  emergency_contact_name: string
  emergency_contact_phone: string
  emergency_contact_relation: string
}

export interface AssignmentDraft {
  position_id: string
  service_id: string
  manager_id: string
}

export interface TermDraft {
  base_salary: string
  weekly_hours: string
  allowances: { key: string; allowance_type_id: string; amount: string }[]
}

export interface ContractDraft extends TermDraft {
  contract_type: string
  start_date: string
  end_date: string
  trial_end_date: string
}

export interface QualificationDraft {
  kind: string
  title: string
  reference: string
  issuer: string
  issued_on: string
  expires_on: string
  is_active: boolean
}

export type ShiftType = Tables['shift_types']['Row']

export interface PlannedShift {
  id: string
  date: string
  code: string
  name: string
  starts_at: string
  ends_at: string
  /** Durée sans la pause. */
  minutes: number
}

/** Une personne sur le planning affiché. */
export interface ScheduleRow {
  employee_id: string
  employee_name: string
  position_name: string
  service_id: string | null
  service_name: string | null
  /** La personne connectée peut la placer. */
  can_plan: boolean
  /** La ligne de la personne connectée. */
  is_self: boolean
  shifts: PlannedShift[]
}

export type AttendanceState = 'UPCOMING' | 'EXPECTED' | 'MISSING' | 'PRESENT' | 'OVERDUE' | 'FORGOTTEN' | 'DONE'

/** Un horaire prévu, un pointage, ou les deux ensemble. */
export interface AttendanceRow {
  employee_id: string
  employee_name: string
  service_name: string | null
  work_date: string
  shift_id: string | null
  shift_name: string | null
  starts_at: string | null
  ends_at: string | null
  attendance_id: string | null
  clocked_in_at: string | null
  clocked_out_at: string | null
  handed_to_id: string | null
  handed_to_name: string | null
  corrected_by_name: string | null
  correction_reason: string | null
  updated_at: string | null
  state: AttendanceState
  late_minutes: number
  early_minutes: number
  worked_minutes: number | null
  planned_minutes: number | null
  /** Suite d'une présence commencée sur l'horaire d'avant. */
  continued: boolean
  can_correct?: boolean
}

export interface TeamMember {
  employee_id: string
  employee_name: string
  has_account: boolean
}

export type LeaveCategory = 'ANNUAL' | 'MATERNITY' | 'SICK' | 'WORK_ACCIDENT' | 'FAMILY' | 'UNPAID' | 'UNJUSTIFIED' | 'SUSPENSION'
export type LeaveStatus = 'REQUESTED' | 'MANAGER_OK' | 'APPROVED' | 'REFUSED' | 'CANCELLED'
/** Jours ouvrables (lundi à samedi, sans les fériés) ou jours du calendrier. */
export type DayUnit = 'WORKING' | 'CALENDAR'

export interface LeaveType extends Omit<Tables['leave_types']['Row'], 'category' | 'day_unit'> {
  category: LeaveCategory
  day_unit: DayUnit
}
export type Holiday = Tables['public_holidays']['Row']

/** Une demande de congé ou une absence notée. */
export interface Leave {
  id: string
  employee_id: string
  employee_name: string
  service_name: string | null
  type_name: string
  category: LeaveCategory
  day_unit: DayUnit
  needs_proof: boolean
  start_date: string
  end_date: string
  days: number
  note: string | null
  status: LeaveStatus
  manager_name: string | null
  manager_by_name: string | null
  decided_by_name: string | null
  decision_note: string | null
  cancel_reason: string | null
  proof_received_on: string | null
  created_at: string
  created_by_name: string | null
  updated_at: string
  is_mine: boolean
  /** La personne connectée peut répondre maintenant. */
  can_answer: boolean
  /** Sa réponse est la décision, pas seulement un premier accord. */
  is_final: boolean
  /** Jours qu'il peut encore prendre à cette date, pour un congé annuel en attente ; vide s'il reste à relever. */
  balance: number | null
  manager_is_me: boolean
  /** Membre des RH : la direction décide. */
  for_direction: boolean
  can_cancel: boolean
  can_record_proof: boolean
  /** Jours pointés pendant l'absence acceptée : à vérifier. */
  worked_days: number
}

export interface LeavePreview {
  days: number
  balance: number | null
  back_on: string
}

export interface LeaveBalance {
  employee_id: string
  employee_name: string
  service_name: string | null
  hire_date: string
  /** Vide : à relever par les RH. */
  balance: number | null
  /** Congés déjà acceptés, à partir de demain. */
  reserved: number
  as_of: string | null
  set_by_name: string | null
  reason: string | null
  can_set: boolean
}

export interface Absence {
  employee_id: string
  start_date: string
  end_date: string
}

export type OvertimeState = 'NONE' | 'RUNNING' | 'TO_DECIDE' | 'CHANGED' | 'APPROVED' | 'REFUSED'

/** Heures supplémentaires d'un agent sur une semaine, en minutes. */
export interface OvertimeRow {
  employee_id: string
  employee_name: string
  service_name: string | null
  worked: number
  minutes_12: number
  minutes_35: number
  minutes_50_day: number
  minutes_50_night: number
  minutes_100: number
  total: number
  /** Un départ manque : à corriger avant de répondre. */
  unfinished: boolean
  state: OvertimeState
  decided_total: number | null
  decided_by_name: string | null
  decision_note: string | null
  /** Acceptées cette année, les autres semaines. */
  year_minutes: number
  can_decide: boolean
  /** Version de la réponse déjà donnée. */
  decided_version: string | null
}
export type OwnOvertime = Tables['overtime_weeks']['Row']

// ------------------------------------------------------------------ paie

export type PayrollStatus = 'DRAFT' | 'SUBMITTED' | 'VALIDATED'

export interface PayrollRun {
  id: string
  /** Premier jour du mois. */
  month: string
  status: PayrollStatus
  employees: number
  gross: number
  net: number
  employer_cost: number
  /** Bulletins qui empêchent l'envoi. */
  to_fix: number
  /** Bulletins avec un point à vérifier, blocages compris. */
  to_check: number
  calculated_at: string | null
  submitted_by_name: string | null
  submitted_at: string | null
  validated_by_name: string | null
  validated_at: string | null
  return_note: string | null
  can_validate: boolean
}

export type LineKind = 'EARNING' | 'DEDUCTION' | 'ADDITION' | 'EMPLOYER'

export interface PayLine {
  kind: LineKind
  code: string
  label: string
  /** Négatif pour une absence ou une régularisation en moins. */
  amount: number
  base?: number
  rate?: number
  quantity?: number
  month?: string
}

export type PayIssueCode = 'NEGATIVE' | 'OVERTIME_CHANGED' | 'OVERTIME_PENDING' | 'SHIFTS_MISSING' | 'DEPARTURE_MISSING' | 'LEAVE_PENDING' | 'PROOF_MISSING' | 'WORKED_ON_LEAVE' | 'CNSS_NUMBER_MISSING' | 'BELOW_MINIMUM_WAGE' | 'LEAVING' | 'DEDUCTIONS' | 'ADVANCE_LEFT' | 'ADVANCE_ENDING'

export interface PayIssue {
  code: PayIssueCode
  /** Empêche l'envoi. */
  blocking: boolean
  detail?: string
}

/** Le calcul d'un bulletin, tel que la base l'a fait et recopié. */
export interface PayslipData {
  identity: {
    name: string
    number: string
    position: string
    category: PositionCategory
    service: string | null
    cnss_number: string | null
    tax_id: string | null
    hire_date: string
    departure_date: string | null
    /** Vide si le contrat a été annulé après une paie. */
    contract_type: ContractType | null
    weekly_hours: number | null
  }
  lines: PayLine[]
  gross: number
  social_base: number
  tax_base: number
  cnss: number
  tax: number
  net: number
  employer_total: number
}

/** Réponse à l'envoi : partie, ou recalculée avec des points à corriger ou à vérifier. */
export interface SubmitOutcome {
  result: 'SENT' | 'TO_FIX' | 'TO_CONFIRM'
  calculated_at: string
}

export interface PayrollGap {
  employee_id: string
  employee_name: string
  /** Sans contrat une partie du mois, ou parti depuis sa dernière paie. */
  reason: 'NO_CONTRACT' | 'LEFT'
}

export interface Payslip {
  id: string
  run_id: string
  employee_id: string
  month: string
  payslip_number: string | null
  data: PayslipData
  issues: PayIssue[]
  validated_at: string | null
}

export interface PayslipDocument extends Payslip {
  facility: { name: string; address: string | null; phone: string | null } | null
  organization: { name: string; legal_name: string | null; tax_id: string | null } | null
}

export type PayInputKind = 'BONUS' | 'ADJUSTMENT' | 'BENEFIT' | 'REIMBURSEMENT' | 'DEDUCTION'
export type PayInput = Omit<Tables['payroll_inputs']['Row'], 'kind'> & { kind: PayInputKind }

export interface TaxBracket {
  /** Vide pour la dernière tranche. */
  up_to: number | null
  rate: number
}
export type PayrollRates = Omit<Tables['payroll_rates']['Row'], 'its_brackets'> & { its_brackets: TaxBracket[] }

// ------------------------------------------------------------------ avances et paiements

export type AdvanceStatus = 'REQUESTED' | 'APPROVED' | 'REFUSED' | 'CANCELLED'

export interface SalaryAdvance {
  id: string
  employee_id: string
  employee_name: string
  employee_number: string
  amount: number
  /** Retenue en autant de paies. */
  months: number
  reason: string | null
  status: AdvanceStatus
  requested_by_name: string | null
  requested_at: string
  decided_by_name: string | null
  decided_at: string | null
  decision_note: string | null
  /** Paiement en cours ou parti. */
  payment_number: string | null
  payment_status: 'TO_SIGN' | 'TO_PAY' | 'PAID' | null
  paid_on: string | null
  /** Déjà retenu par des paies validées. */
  repaid: number
  /** Départ noté, ou plus de contrat de salarié : aucune paie ne la retiendra. */
  is_stopped: boolean
  can_decide: boolean
  can_cancel: boolean
}

export interface AdvanceRoom {
  base_salary: number
  max_percent: number
  max_months: number
  allowed: number
  in_progress: number
  available: number
}
export interface AdvanceRules { max_percent: number; max_months: number }

export type DueKind = 'SALARY' | 'ADVANCE' | 'CNSS' | 'TAX'

/** Ce qui est dû et pas encore mis en paiement. */
export interface StaffDue {
  kind: DueKind
  target_id: string
  /** Vide pour la CNSS et les impôts. */
  employee_name: string | null
  employee_number: string | null
  month: string | null
  amount: number
  /** Avance d'une personne partie : elle ne se paie plus. */
  is_stopped: boolean
}

export interface StaffPaymentLine {
  id: string
  name: string | null
  number: string | null
  month: string | null
  amount: number
  /** Argent revenu : la ligne est de nouveau à payer. */
  returned_on: string | null
  return_reason: string | null
  can_return: boolean
}

export interface StaffPayment {
  id: string
  payment_number: string
  kind: DueKind
  subject: string
  method: PaymentMethod
  account_name: string | null
  amount: number
  fees: number
  reference: string | null
  received_by: string | null
  notes: string | null
  direction_required: boolean
  status: PaymentStatus
  recorded_by_name: string | null
  recorded_at: string
  finance_name: string | null
  finance_at: string | null
  direction_name: string | null
  direction_at: string | null
  paid_on: string | null
  paid_by_name: string | null
  ended_by_name: string | null
  ended_at: string | null
  end_reason: string | null
  lines: StaffPaymentLine[]
  can_sign: boolean
  can_complete: boolean
  can_cancel: boolean
}

/** Salaire, CNSS ou impôt payé avant le départ de la comptabilité. */
export interface SettledDue {
  id: string
  kind: DueKind
  employee_name: string | null
  employee_number: string | null
  month: string
  amount: number
  paid_on: string
  reason: string
  recorded_by_name: string | null
  recorded_at: string
  can_undo: boolean
}

// ------------------------------------------------------------------ états et prestataires

export interface StatementAmounts {
  gross: number
  social_base: number
  cnss: number
  cnss_employer: number
  cnss_family: number
  cnss_accident: number
  tax_base: number
  tax: number
  tv_fee: number
  vps: number
}

export interface StatementRow extends StatementAmounts {
  employee_id: string
  name: string
  number: string
  cnss_number: string | null
  tax_id: string | null
  position: string
  hire_date: string
  departure_date: string | null
  by_month: { month: string; gross: number; social_base: number }[]
}

export interface PayrollStatement {
  employer: { name: string; tax_id: string | null; facility: string; address: string | null; phone: string | null; cnss_number: string | null }
  months: { month: string; is_validated: boolean }[]
  rows: StatementRow[]
}

export interface ProviderInvoice {
  id: string
  number: string
  reference: string
  status: 'TO_APPROVE' | 'APPROVED' | 'REFUSED'
  sessions: number
  total: number
  paid: number
}

/** Un mois de vacations d'un prestataire. */
export interface ProviderMonth {
  employee_id: string
  employee_name: string
  employee_number: string
  has_tax_id: boolean
  month: string
  sessions: number
  amount: number
  /** Arrivées sans départ pointé : elles ne comptent pas. */
  unfinished: number
  has_supplier: boolean
  /** Un fournisseur porte déjà ce nom. */
  same_name: boolean
  invoices: ProviderInvoice[]
}

export interface ProviderSessions {
  name: string
  number: string
  tax_id: string | null
  position: string
  month: string
  sessions: { day: string; clocked_in_at: string; clocked_out_at: string; rate: number }[]
}
