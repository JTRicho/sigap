import { toServiceError } from '@/core/data/serviceError'
import type { DeathCorrectionResult } from '@/modules/hospitalization/components/deathCorrectionRules'
import { getSupabase } from '@/core/supabase/client'
import type {
  AnesthesiaRecord, Assessment, Destination, ExtraMember, OperatingRoom, OperativeReport, PatientRef, SafetyCheck,
  SafetyPhase, StaffMember, Surgery, SurgeryAddendum, SurgeryDetail, SurgerySummary, SurgicalProcedure, TeamMember,
  TimeEvent, Urgency,
} from '../types'

type Name = { display_name: string } | null

const SUMMARY_SELECT = 'id, surgery_number, status, urgency, requested_at, planned_start_at, planned_duration_minutes, '
  + 'patient_out_room_at, cancelled_at, closed_at, indication, procedure:surgical_procedures(name), '
  + 'room:operating_rooms(name), surgeon:profiles!surgeries_surgeon_id_fkey(display_name), '
  + 'patient:patients(id, last_name, first_name, patient_number, gender)'

type SummaryRow = Omit<SurgerySummary, 'procedureName' | 'roomName' | 'surgeonName'> & {
  procedure: { name: string } | null
  room: { name: string } | null
  surgeon: Name
}

function toSummary({ procedure, room, surgeon, ...row }: SummaryRow): SurgerySummary {
  return { ...row, procedureName: procedure?.name ?? '', roomName: room?.name ?? null, surgeonName: surgeon?.display_name ?? null }
}

export interface SurgeryBoard {
  requested: SurgerySummary[]
  planned: SurgerySummary[]
  recent: SurgerySummary[]
}

/** Tableau du bloc : demandes à programmer, programme (en cours et à venir), terminées depuis 30 jours. */
export async function getBoard(facilityId: string): Promise<SurgeryBoard> {
  const supabase = getSupabase()
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString()
  const [requested, planned, recent] = await Promise.all([
    supabase.from('surgeries').select(SUMMARY_SELECT).eq('facility_id', facilityId).eq('status', 'REQUESTED')
      .order('requested_at').limit(100),
    supabase.from('surgeries').select(SUMMARY_SELECT).eq('facility_id', facilityId)
      .in('status', ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED']).order('planned_start_at').limit(200),
    supabase.from('surgeries').select(SUMMARY_SELECT).eq('facility_id', facilityId).in('status', ['CLOSED', 'CANCELLED'])
      .gte('updated_at', since).order('updated_at', { ascending: false }).limit(50),
  ])
  for (const r of [requested, planned, recent]) if (r.error) throw toServiceError(r.error)
  const map = (rows: unknown) => (rows as SummaryRow[]).map(toSummary)
  return { requested: map(requested.data), planned: map(planned.data), recent: map(recent.data) }
}

export async function listForPatient(patientId: string): Promise<SurgerySummary[]> {
  const { data, error } = await getSupabase().from('surgeries').select(SUMMARY_SELECT).eq('patient_id', patientId)
    .order('requested_at', { ascending: false }).limit(50)
  if (error) throw toServiceError(error)
  return (data as unknown as SummaryRow[]).map(toSummary)
}

export async function getSurgery(id: string): Promise<SurgeryDetail | null> {
  const supabase = getSupabase()
  const [surgery, team, assessments, checks, anesthesia, report, addenda] = await Promise.all([
    supabase.from('surgeries').select('*, patient:patients(id, last_name, first_name, patient_number, gender, status), '
      + 'procedure:surgical_procedures(code, name, specialty, is_caesarean, default_duration_minutes), room:operating_rooms(name), '
      + 'requester:profiles!surgeries_requested_by_fkey(display_name), surgeon:profiles!surgeries_surgeon_id_fkey(display_name), '
      + 'anesthetist:profiles!surgeries_anesthetist_id_fkey(display_name), '
      + 'canceller:profiles!surgeries_cancelled_by_fkey(display_name), '
      + 'corrector:profiles!surgeries_death_corrected_by_fkey(display_name)').eq('id', id).maybeSingle(),
    supabase.from('surgery_team_members').select('*, member:profiles!surgery_team_members_user_id_fkey(display_name)')
      .eq('surgery_id', id).order('team_role'),
    supabase.from('anesthesia_assessments')
      .select('*, anesthetist:profiles!anesthesia_assessments_anesthetist_id_fkey(display_name)')
      .eq('surgery_id', id).order('assessed_at', { ascending: false }),
    supabase.from('surgical_safety_checks').select('*').eq('surgery_id', id).order('completed_at'),
    supabase.from('anesthesia_records').select('*').eq('surgery_id', id).maybeSingle(),
    supabase.from('operative_reports').select('*').eq('surgery_id', id).maybeSingle(),
    supabase.from('surgery_addenda').select('*, author:profiles!surgery_addenda_author_id_fkey(display_name)')
      .eq('surgery_id', id).order('created_at'),
  ])
  for (const r of [surgery, team, assessments, checks, anesthesia, report, addenda]) if (r.error) throw toServiceError(r.error)
  if (!surgery.data) return null
  const { patient, procedure, room, requester, surgeon, anesthetist, canceller, corrector, ...row } = surgery.data as unknown as Surgery & {
    patient: PatientRef | null
    procedure: SurgeryDetail['procedure']
    room: { name: string } | null
    requester: Name
    surgeon: Name
    anesthetist: Name
    canceller: Name
    corrector: Name
  }
  return {
    surgery: row,
    patient,
    procedure,
    roomName: room?.name ?? null,
    requesterName: requester?.display_name ?? null,
    surgeonName: surgeon?.display_name ?? null,
    anesthetistName: anesthetist?.display_name ?? null,
    cancelledByName: canceller?.display_name ?? null,
    deathCorrectedByName: corrector?.display_name ?? null,
    team: (team.data as unknown as (TeamMember & { member: Name })[]).map(({ member, ...m }) => ({
      ...m, name: member?.display_name ?? m.external_name ?? '—',
    })),
    assessments: (assessments.data as unknown as (Assessment & { anesthetist: Name })[]).map(({ anesthetist: a, ...x }) => ({
      ...x, anesthetist_name: a?.display_name ?? null,
    })),
    checks: checks.data as SafetyCheck[],
    anesthesiaRecord: (anesthesia.data as AnesthesiaRecord | null) ?? null,
    operativeReport: (report.data as OperativeReport | null) ?? null,
    addenda: (addenda.data as unknown as (SurgeryAddendum & { author: Name })[]).map(({ author, ...a }) => ({
      ...a, author_name: author?.display_name ?? null,
    })),
  }
}

export async function listProcedures(): Promise<SurgicalProcedure[]> {
  const { data, error } = await getSupabase().from('surgical_procedures').select('*').eq('is_active', true).order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function listRooms(facilityId: string): Promise<OperatingRoom[]> {
  const { data, error } = await getSupabase().from('operating_rooms').select('*').eq('facility_id', facilityId)
    .eq('is_active', true).order('code')
  if (error) throw toServiceError(error)
  return data
}

export async function listStaff(facilityId: string): Promise<StaffMember[]> {
  const { data, error } = await getSupabase().rpc('surgery_staff', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export interface RequestInput {
  patientId: string
  facilityId: string
  procedureId: string
  urgency: Urgency
  indication: string
  notes: string
}

export async function requestSurgery(input: RequestInput): Promise<Surgery> {
  const { data, error } = await getSupabase().rpc('request_surgery', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_procedure_id: input.procedureId,
    p_urgency: input.urgency,
    p_indication: input.indication,
    p_notes: input.notes.trim() === '' ? undefined : input.notes,
  })
  if (error) throw toServiceError(error)
  return data
}

export interface ScheduleInput {
  expectedUpdatedAt: string
  roomId: string
  plannedStartAt: string
  durationMinutes: number
  surgeonId: string
  anesthetistId: string
  team: ExtraMember[]
}

export async function scheduleSurgery(id: string, input: ScheduleInput): Promise<Surgery> {
  const { data, error } = await getSupabase().rpc('schedule_surgery', {
    p_surgery_id: id,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_room_id: input.roomId,
    p_planned_start_at: input.plannedStartAt,
    p_duration_minutes: input.durationMinutes,
    p_surgeon_id: input.surgeonId,
    p_anesthetist_id: input.anesthetistId,
    p_team: input.team.map((m) => (m.user_id ? { role: m.role, user_id: m.user_id } : { role: m.role, name: m.name })),
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelSurgery(id: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_surgery', { p_surgery_id: id, p_reason: reason })
  if (error) throw toServiceError(error)
}

export interface AssessmentInput {
  asaClass: number
  mallampati: number | null
  fastingConfirmed: boolean
  decision: 'FIT' | 'UNFIT' | 'DEFERRED'
  allergies: string
  medicalHistory: string
  currentTreatments: string
  airwayNotes: string
  decisionNotes: string
}

const opt = (v: string) => (v.trim() === '' ? undefined : v)
/** Paramètre SANS valeur par défaut en base : il faut envoyer null (une clé absente rend la fonction introuvable). */
const optNull = (v: string) => (v.trim() === '' ? null : v) as unknown as string

export async function recordAssessment(id: string, input: AssessmentInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_anesthesia_assessment', {
    p_surgery_id: id,
    p_asa_class: input.asaClass,
    // Facultatif : null est accepté par la base.
    p_mallampati: input.mallampati as number,
    p_fasting_confirmed: input.fastingConfirmed,
    p_decision: input.decision,
    p_allergies: opt(input.allergies),
    p_medical_history: opt(input.medicalHistory),
    p_current_treatments: opt(input.currentTreatments),
    p_airway_notes: opt(input.airwayNotes),
    p_decision_notes: opt(input.decisionNotes),
  })
  if (error) throw toServiceError(error)
}

export async function startSurgery(id: string, at?: string): Promise<void> {
  const { error } = await getSupabase().rpc('start_surgery', { p_surgery_id: id, p_at: at })
  if (error) throw toServiceError(error)
}

export async function completeSafetyCheck(id: string, phase: SafetyPhase, items: Record<string, string>, notes: string,
                                          at?: string): Promise<void> {
  const { error } = await getSupabase().rpc('complete_safety_check', {
    p_surgery_id: id, p_phase: phase, p_items: items, p_notes: opt(notes), p_completed_at: at,
  })
  if (error) throw toServiceError(error)
}

export async function recordTime(id: string, event: TimeEvent, at?: string, destination?: Destination): Promise<void> {
  const { error } = await getSupabase().rpc('record_surgery_time', {
    p_surgery_id: id, p_event: event, p_at: at, p_destination: destination,
  })
  if (error) throw toServiceError(error)
}

/** Décès déclaré par erreur : la vraie destination remplace « décédé », le dossier du patient redevient actif. */
export async function correctDeath(id: string, reason: string, destination: Destination): Promise<DeathCorrectionResult> {
  const { data, error } = await getSupabase().rpc('correct_surgery_death', {
    p_surgery_id: id, p_reason: reason, p_destination: destination,
  })
  if (error) throw toServiceError(error)
  return data as unknown as DeathCorrectionResult
}

export async function abortSurgery(id: string, reason: string, destination: Destination, at?: string): Promise<void> {
  const { error } = await getSupabase().rpc('abort_surgery', {
    p_surgery_id: id, p_reason: reason, p_destination: destination, p_at: at,
  })
  if (error) throw toServiceError(error)
}

export interface AnesthesiaInput {
  anesthesiaType: string
  drugs: string
  fluids: string
  monitoringNotes: string
  incidents: string
  bloodLossMl: number | null
}

export async function saveAnesthesiaRecord(id: string, expectedUpdatedAt: string, input: AnesthesiaInput): Promise<AnesthesiaRecord> {
  const { data, error } = await getSupabase().rpc('save_anesthesia_record', {
    p_surgery_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_anesthesia_type: optNull(input.anesthesiaType),
    p_drugs: optNull(input.drugs),
    p_fluids: opt(input.fluids),
    p_monitoring_notes: opt(input.monitoringNotes),
    p_incidents: opt(input.incidents),
    p_blood_loss_ml: input.bloodLossMl ?? undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function signAnesthesiaRecord(id: string, expectedUpdatedAt: string): Promise<void> {
  const { error } = await getSupabase().rpc('sign_anesthesia_record', { p_surgery_id: id, p_expected_updated_at: expectedUpdatedAt })
  if (error) throw toServiceError(error)
}

export interface ReportInput {
  procedurePerformed: string
  technique: string
  findings: string
  complications: string
  specimens: string
  postoperativeOrders: string
}

/** expectedUpdatedAt vide : premier enregistrement (création du compte rendu). */
export async function saveOperativeReport(id: string, expectedUpdatedAt: string | null, input: ReportInput): Promise<OperativeReport> {
  const { data, error } = await getSupabase().rpc('save_operative_report', {
    p_surgery_id: id,
    p_expected_updated_at: expectedUpdatedAt as string,
    p_procedure_performed: optNull(input.procedurePerformed),
    p_technique: optNull(input.technique),
    p_findings: opt(input.findings),
    p_complications: opt(input.complications),
    p_specimens: opt(input.specimens),
    p_postoperative_orders: opt(input.postoperativeOrders),
  })
  if (error) throw toServiceError(error)
  return data
}

export async function signOperativeReport(id: string, expectedUpdatedAt: string): Promise<void> {
  const { error } = await getSupabase().rpc('sign_operative_report', { p_surgery_id: id, p_expected_updated_at: expectedUpdatedAt })
  if (error) throw toServiceError(error)
}

export async function addAddendum(id: string, document: 'OPERATIVE_REPORT' | 'ANESTHESIA_RECORD', content: string): Promise<void> {
  const { error } = await getSupabase().rpc('add_surgery_addendum', { p_surgery_id: id, p_document: document, p_content: content })
  if (error) throw toServiceError(error)
}

/** État du forfait de l'intervention (l'équipe du bloc ne lit pas les factures). */
export interface SurgeryBilling {
  status: 'NOT_BILLED' | 'DUE' | 'PAID'
  invoice_number: string | null
}

export async function getSurgeryBilling(id: string): Promise<SurgeryBilling> {
  const { data, error } = await getSupabase().rpc('surgery_billing', { p_surgery_id: id })
  if (error) throw toServiceError(error)
  return data as unknown as SurgeryBilling
}
