import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
export type Surgery = Tables['surgeries']['Row']
export type OperatingRoom = Tables['operating_rooms']['Row']
export type SurgicalProcedure = Tables['surgical_procedures']['Row']
export type TeamMemberRow = Tables['surgery_team_members']['Row']
export type AssessmentRow = Tables['anesthesia_assessments']['Row']
export type SafetyCheck = Tables['surgical_safety_checks']['Row']
export type AnesthesiaRecord = Tables['anesthesia_records']['Row']
export type OperativeReport = Tables['operative_reports']['Row']
export type SurgeryAddendumRow = Tables['surgery_addenda']['Row']

export type SurgeryStatus = 'REQUESTED' | 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CLOSED' | 'CANCELLED'
export type Urgency = 'ELECTIVE' | 'URGENT' | 'EMERGENCY'
export type SafetyPhase = 'SIGN_IN' | 'TIME_OUT' | 'SIGN_OUT'
export type TimeEvent = 'ANESTHESIA_START' | 'INCISION' | 'CLOSURE' | 'PATIENT_OUT'
export type Destination = 'WARD' | 'HOME' | 'ICU' | 'TRANSFER' | 'DECEASED'
export type TeamRole = 'SURGEON' | 'ASSISTANT' | 'ANESTHETIST' | 'NURSE' | 'OTHER'

export interface PatientRef {
  id: string
  last_name: string
  first_name: string
  patient_number: string
  gender: string
  /** Lu seulement dans le détail d'une intervention. */
  status?: string
}

/** Ligne de liste (tableau du bloc, fiche patient). */
export interface SurgerySummary {
  id: string
  surgery_number: string
  status: SurgeryStatus
  urgency: Urgency
  requested_at: string
  planned_start_at: string | null
  planned_duration_minutes: number | null
  patient_out_room_at: string | null
  cancelled_at: string | null
  closed_at: string | null
  indication: string
  procedureName: string
  roomName: string | null
  surgeonName: string | null
  patient: PatientRef | null
}

export type TeamMember = TeamMemberRow & { name: string }
export type Assessment = AssessmentRow & { anesthetist_name: string | null }
export type SurgeryAddendum = SurgeryAddendumRow & { author_name: string | null }

/** Une intervention avec tout ce qu'il faut pour l'afficher (ce que les droits permettent de lire). */
export interface SurgeryDetail {
  surgery: Surgery
  patient: PatientRef | null
  procedure: Pick<SurgicalProcedure, 'code' | 'name' | 'specialty' | 'is_caesarean' | 'default_duration_minutes'> | null
  roomName: string | null
  requesterName: string | null
  surgeonName: string | null
  anesthetistName: string | null
  cancelledByName: string | null
  deathCorrectedByName: string | null
  team: TeamMember[]
  assessments: Assessment[]
  checks: SafetyCheck[]
  anesthesiaRecord: AnesthesiaRecord | null
  operativeReport: OperativeReport | null
  addenda: SurgeryAddendum[]
}

export interface StaffMember {
  user_id: string
  display_name: string
  is_surgeon: boolean
  is_anesthetist: boolean
}

/** Membre d'équipe en plus du chirurgien et de l'anesthésiste (saisie). */
export interface ExtraMember {
  role: 'ASSISTANT' | 'NURSE' | 'OTHER'
  /** Compte (ayant accès au bloc) OU nom. */
  user_id?: string
  name?: string
}
