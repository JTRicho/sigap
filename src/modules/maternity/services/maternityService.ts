import { toServiceError } from '@/core/data/serviceError'
import type { DeathCorrectionResult } from '@/modules/hospitalization/components/deathCorrectionRules'
import { getSupabase } from '@/core/supabase/client'
import type {
  AddendumDocument, AntenatalVisit, Caesarean, CancelType, CloseOutcome, Delivery, DeliveryDetail, DeliveryMode,
  DeliveryRoom, DeliverySummary, DischargeDestination, EndType, MaternityAddendum, NewbornOutcome, NewbornWithRecord,
  PatientRef, Perineum, PlaceOfBirth, Pregnancy, PregnancyDetail, PregnancyFlags, PregnancySummary, Presentation, RiskLevel,
  ScreeningResult, StaffMember, StaffPermission, DeliveryBilling, UrineProtein,
} from '../types'

type Name = { display_name: string } | null

const PATIENT = 'patient:patients(id, last_name, first_name, patient_number, gender, status)'

// Les accouchements n'ont pas de lien direct vers patients : on passe par la grossesse.
const DELIVERY_SELECT = 'id, delivery_number, pregnancy_id, status, admitted_at, labor_started_at, delivered_at, '
  + 'delivery_mode, room:delivery_rooms(name), pregnancy:pregnancies!deliveries_pregnancy('
  + `lmp_date, expected_due_date, gravida, parity, risk_level, hiv_status, ${PATIENT})`

type DeliveryRow = Omit<DeliverySummary, 'roomName' | 'patient' | 'pregnancy'> & {
  room: { name: string } | null
  pregnancy: (PregnancyFlags & { patient: PatientRef | null }) | null
}

function toDeliverySummary({ room, pregnancy, ...row }: DeliveryRow): DeliverySummary {
  const { patient = null, ...flags } = pregnancy ?? {}
  return { ...row, roomName: room?.name ?? null, patient, pregnancy: pregnancy ? (flags as PregnancyFlags) : null }
}

const PREGNANCY_SELECT = 'id, pregnancy_number, status, lmp_date, expected_due_date, risk_level, created_at, '
  + `referent:profiles!pregnancies_referent_id_fkey(display_name), ${PATIENT}, `
  + 'visits:antenatal_visits!antenatal_visits_pregnancy(visit_number, next_visit_date)'

type PregnancyRow = Omit<PregnancySummary, 'referentName' | 'nextVisitDate' | 'visitCount'> & {
  referent: Name
  visits: { visit_number: number; next_visit_date: string | null }[]
}

function toPregnancySummary({ referent, visits, ...row }: PregnancyRow): PregnancySummary {
  const last = [...visits].sort((a, b) => b.visit_number - a.visit_number)[0]
  return {
    ...row,
    referentName: referent?.display_name ?? null,
    nextVisitDate: last?.next_visit_date ?? null,
    visitCount: visits.length,
  }
}

export interface MaternityBoard {
  /** En travail ou accouchées pas encore sorties. */
  inRoom: DeliverySummary[]
  /** Grossesses suivies (en cours). */
  ongoing: PregnancySummary[]
  /** Sorties ou admissions annulées depuis 30 jours. */
  recent: DeliverySummary[]
}

export async function getBoard(facilityId: string): Promise<MaternityBoard> {
  const supabase = getSupabase()
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString()
  const [inRoom, ongoing, recent] = await Promise.all([
    supabase.from('deliveries').select(DELIVERY_SELECT).eq('facility_id', facilityId).in('status', ['IN_LABOR', 'DELIVERED'])
      .order('admitted_at').limit(100),
    supabase.from('pregnancies').select(PREGNANCY_SELECT).eq('facility_id', facilityId).eq('status', 'ONGOING')
      .order('expected_due_date', { nullsFirst: false }).limit(300),
    supabase.from('deliveries').select(DELIVERY_SELECT).eq('facility_id', facilityId).in('status', ['CLOSED', 'CANCELLED'])
      .gte('updated_at', since).order('updated_at', { ascending: false }).limit(50),
  ])
  for (const r of [inRoom, ongoing, recent]) if (r.error) throw toServiceError(r.error)
  return {
    inRoom: (inRoom.data as unknown as DeliveryRow[]).map(toDeliverySummary),
    ongoing: (ongoing.data as unknown as PregnancyRow[]).map(toPregnancySummary),
    recent: (recent.data as unknown as DeliveryRow[]).map(toDeliverySummary),
  }
}

export interface BirthSummary {
  delivery_id: string
  delivery_number: string
  born_at: string
  birth_weight_g: number | null
  apgar_1: number | null
  apgar_5: number | null
  gestational_age_weeks: number | null
  mother: { id: string; last_name: string; first_name: string } | null
}

export interface PatientMaternity {
  pregnancies: PregnancySummary[]
  deliveries: DeliverySummary[]
  /** Si la patiente est née ici : l'accouchement de sa mère et le résumé de la naissance. */
  birth: BirthSummary | null
}

export async function getPatientMaternity(patientId: string): Promise<PatientMaternity> {
  const supabase = getSupabase()
  const [pregnancies, deliveries, birth] = await Promise.all([
    supabase.from('pregnancies').select(PREGNANCY_SELECT).eq('patient_id', patientId)
      .order('created_at', { ascending: false }).limit(30),
    supabase.from('deliveries').select(DELIVERY_SELECT).eq('patient_id', patientId)
      .order('admitted_at', { ascending: false }).limit(30),
    supabase.from('newborns').select('born_at, birth_weight_g, apgar_1, apgar_5, delivery:deliveries!newborns_delivery(id, '
      + 'delivery_number, gestational_age_weeks, pregnancy:pregnancies!deliveries_pregnancy(patient:patients(id, last_name, first_name)))')
      .eq('patient_id', patientId).maybeSingle(),
  ])
  for (const r of [pregnancies, deliveries, birth]) if (r.error) throw toServiceError(r.error)
  const born = birth.data as unknown as (Pick<BirthSummary, 'born_at' | 'birth_weight_g' | 'apgar_1' | 'apgar_5'> & {
    delivery: { id: string; delivery_number: string; gestational_age_weeks: number | null
                pregnancy: { patient: BirthSummary['mother'] } | null } | null
  }) | null
  return {
    pregnancies: (pregnancies.data as unknown as PregnancyRow[]).map(toPregnancySummary),
    deliveries: (deliveries.data as unknown as DeliveryRow[]).map(toDeliverySummary),
    birth: born?.delivery
      ? {
          delivery_id: born.delivery.id, delivery_number: born.delivery.delivery_number, born_at: born.born_at,
          birth_weight_g: born.birth_weight_g, apgar_1: born.apgar_1, apgar_5: born.apgar_5,
          gestational_age_weeks: born.delivery.gestational_age_weeks, mother: born.delivery.pregnancy?.patient ?? null,
        }
      : null,
  }
}

const ADDENDA_SELECT = '*, author:profiles!maternity_addenda_author_id_fkey(display_name)'

function toAddenda(rows: unknown): MaternityAddendum[] {
  return (rows as (MaternityAddendum & { author: Name })[]).map(({ author, ...a }) => ({
    ...a, author_name: author?.display_name ?? null,
  }))
}

export async function getPregnancy(id: string): Promise<PregnancyDetail | null> {
  const supabase = getSupabase()
  const [pregnancy, visits, deliveries, addenda] = await Promise.all([
    supabase.from('pregnancies').select(`*, ${PATIENT}, referent:profiles!pregnancies_referent_id_fkey(display_name), `
      + 'ender:profiles!pregnancies_ended_by_fkey(display_name)').eq('id', id).maybeSingle(),
    supabase.from('antenatal_visits').select('*, author:profiles!antenatal_visits_author_id_fkey(display_name)')
      .eq('pregnancy_id', id).order('visit_number'),
    supabase.from('deliveries').select(DELIVERY_SELECT).eq('pregnancy_id', id).order('admitted_at'),
    supabase.from('maternity_addenda').select(ADDENDA_SELECT).eq('pregnancy_id', id).order('created_at'),
  ])
  for (const r of [pregnancy, visits, deliveries, addenda]) if (r.error) throw toServiceError(r.error)
  if (!pregnancy.data) return null
  const { patient, referent, ender, ...row } = pregnancy.data as unknown as Pregnancy & {
    patient: PatientRef | null
    referent: Name
    ender: Name
  }
  return {
    pregnancy: row,
    patient,
    referentName: referent?.display_name ?? null,
    endedByName: ender?.display_name ?? null,
    visits: (visits.data as unknown as (AntenatalVisit & { author: Name })[]).map(({ author, ...v }) => ({
      ...v, author_name: author?.display_name ?? null,
    })),
    deliveries: (deliveries.data as unknown as DeliveryRow[]).map(toDeliverySummary),
    addenda: toAddenda(addenda.data),
  }
}

export async function getDelivery(id: string): Promise<DeliveryDetail | null> {
  const supabase = getSupabase()
  const delivery = await supabase.from('deliveries').select(
    '*, room:delivery_rooms(name), corrector:profiles!deliveries_death_corrected_by_fkey(display_name), admitter:profiles!deliveries_admitted_by_fkey(display_name), '
    + 'deliverer:profiles!deliveries_delivered_by_fkey(display_name), '
    + 'pregnancy:pregnancies!deliveries_pregnancy(id, pregnancy_number, status, lmp_date, expected_due_date, gravida, parity, '
    + `risk_level, risk_factors, hiv_status, hbsag_status, syphilis_status, ${PATIENT})`,
  ).eq('id', id).maybeSingle()
  if (delivery.error) throw toServiceError(delivery.error)
  if (!delivery.data) return null
  const { room, corrector, admitter, deliverer, pregnancy, ...row } = delivery.data as unknown as Delivery & {
    room: { name: string } | null
    corrector: Name
    admitter: Name
    deliverer: Name
    pregnancy: (NonNullable<DeliveryDetail['pregnancy']> & { patient: PatientRef | null }) | null
  }
  const [newborns, addenda] = await Promise.all([
    getSupabase().from('newborns').select('*, record:patients(id, patient_number, last_name, first_name), corrector:profiles!newborns_death_corrected_by_fkey(display_name)')
      .eq('delivery_id', id).order('birth_order'),
    getSupabase().from('maternity_addenda').select(ADDENDA_SELECT).eq('pregnancy_id', row.pregnancy_id).order('created_at'),
  ])
  for (const r of [newborns, addenda]) if (r.error) throw toServiceError(r.error)
  const babies = (newborns.data as unknown as (NewbornWithRecord & { corrector: Name })[])
    .map(({ corrector: c, ...b }) => ({ ...b, deathCorrectedByName: c?.display_name ?? null }))
  const babyIds = new Set(babies.map((b) => b.id))
  const { patient, ...preg } = pregnancy ?? { patient: null }
  return {
    delivery: row,
    pregnancy: pregnancy ? (preg as DeliveryDetail['pregnancy']) : null,
    patient,
    roomName: room?.name ?? null,
    admittedByName: admitter?.display_name ?? null,
    deliveredByName: deliverer?.display_name ?? null,
    deathCorrectedByName: corrector?.display_name ?? null,
    newborns: babies,
    // Avenants de cet accouchement et de ses nouveau-nés seulement.
    addenda: toAddenda(addenda.data).filter((a) => a.document_id === id || babyIds.has(a.document_id)),
  }
}

/** Grossesse en cours d'une patiente (une au plus). */
export async function getOngoingPregnancy(patientId: string): Promise<(PregnancyFlags & { id: string; facility_id: string }) | null> {
  const { data, error } = await getSupabase().from('pregnancies')
    .select('id, facility_id, lmp_date, expected_due_date, gravida, parity, risk_level, hiv_status').eq('patient_id', patientId)
    .eq('status', 'ONGOING').maybeSingle()
  if (error) throw toServiceError(error)
  return data as (PregnancyFlags & { id: string; facility_id: string }) | null
}

/** Grossesse en cours suivie sur un AUTRE site (numéro et nom du site), ou null. */
export async function getPregnancyElsewhere(patientId: string, facilityId: string): Promise<{ pregnancy_number: string; facility_name: string } | null> {
  const { data, error } = await getSupabase().rpc('ongoing_pregnancy_elsewhere', { p_patient_id: patientId, p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data[0] ?? null
}

export async function listRooms(facilityId: string): Promise<DeliveryRoom[]> {
  const { data, error } = await getSupabase().from('delivery_rooms').select('*').eq('facility_id', facilityId)
    .eq('is_active', true).order('code')
  if (error) throw toServiceError(error)
  return data
}

export async function listStaff(facilityId: string, permission: StaffPermission): Promise<StaffMember[]> {
  const { data, error } = await getSupabase().rpc('maternity_staff', { p_facility_id: facilityId, p_permission: permission })
  if (error) throw toServiceError(error)
  return data
}

/** Où en est le forfait d'accouchement (la maternité ne lit pas les factures). */
export async function getDeliveryBilling(deliveryId: string): Promise<DeliveryBilling> {
  const { data, error } = await getSupabase().rpc('delivery_billing', { p_delivery_id: deliveryId })
  if (error) throw toServiceError(error)
  return data as unknown as DeliveryBilling
}

export async function listCaesareans(deliveryId: string): Promise<Caesarean[]> {
  const { data, error } = await getSupabase().rpc('caesareans_for_delivery', { p_delivery_id: deliveryId })
  if (error) throw toServiceError(error)
  return data as Caesarean[]
}

/** Texte vide → null (la base refuse les chaînes vides). */
function text(value: string): string | null {
  return value.trim() === '' ? null : value.trim()
}

export interface PregnancyInput {
  lmpDate: string | null
  expectedDueDate: string | null
  /** Terme estimé (semaines) quand la date des règles est inconnue. */
  estimatedWeeks: number | null
  gravida: number | null
  parity: number | null
  riskLevel: RiskLevel
  riskFactors: string
  notes: string
  referentId: string | null
  priorVisitsElsewhere: number
}

export async function registerPregnancy(patientId: string, facilityId: string, input: PregnancyInput): Promise<Pregnancy> {
  const { data, error } = await getSupabase().rpc('register_pregnancy', {
    p_patient_id: patientId,
    p_facility_id: facilityId,
    p_lmp_date: input.lmpDate as string,
    p_expected_due_date: input.expectedDueDate as string,
    p_gravida: input.gravida as number,
    p_parity: input.parity as number,
    p_risk_level: input.riskLevel,
    p_risk_factors: text(input.riskFactors) ?? undefined,
    p_notes: text(input.notes) ?? undefined,
    p_referent_id: input.referentId ?? undefined,
    p_estimated_weeks: input.estimatedWeeks ?? undefined,
    p_prior_visits_elsewhere: input.priorVisitsElsewhere,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function updatePregnancy(id: string, expectedUpdatedAt: string, input: PregnancyInput): Promise<Pregnancy> {
  const { data, error } = await getSupabase().rpc('update_pregnancy', {
    p_pregnancy_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_lmp_date: input.lmpDate as string,
    p_expected_due_date: input.expectedDueDate as string,
    p_gravida: input.gravida as number,
    p_parity: input.parity as number,
    p_risk_level: input.riskLevel,
    p_risk_factors: text(input.riskFactors) as string,
    p_notes: text(input.notes) as string,
    p_referent_id: input.referentId as string,
    p_estimated_weeks: input.estimatedWeeks ?? undefined,
    p_prior_visits_elsewhere: input.priorVisitsElsewhere,
  })
  if (error) throw toServiceError(error)
  return data
}

export interface ScreeningInput {
  hivStatus: ScreeningResult | null
  hivTestedOn: string | null
  hbsagStatus: ScreeningResult | null
  hbsagTestedOn: string | null
  syphilisStatus: ScreeningResult | null
  syphilisTestedOn: string | null
}

export async function recordScreening(id: string, expectedUpdatedAt: string, input: ScreeningInput): Promise<Pregnancy> {
  const { data, error } = await getSupabase().rpc('record_pregnancy_screening', {
    p_pregnancy_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_hiv_status: input.hivStatus as string,
    p_hiv_tested_on: input.hivTestedOn as string,
    p_hbsag_status: input.hbsagStatus as string,
    p_hbsag_tested_on: input.hbsagTestedOn as string,
    p_syphilis_status: input.syphilisStatus as string,
    p_syphilis_tested_on: input.syphilisTestedOn as string,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function closePregnancy(id: string, outcome: CloseOutcome, reason: string, endType: EndType | null): Promise<Pregnancy> {
  const { data, error } = await getSupabase().rpc('close_pregnancy', {
    p_pregnancy_id: id, p_outcome: outcome, p_reason: reason, p_end_type: endType ?? undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

export interface VisitInput {
  /** Champ date et heure, déjà converti en ISO ; null = maintenant. */
  visitedAt: string | null
  weightKg: number | null
  systolicBp: number | null
  diastolicBp: number | null
  fundalHeightCm: number | null
  fetalHeartRate: number | null
  fetalPresentation: Presentation | null
  fetalMovements: boolean | null
  edema: boolean | null
  urineProtein: UrineProtein | null
  riskLevel: RiskLevel | null
  notes: string
  nextVisitDate: string | null
  encounterId: string | null
}

export async function recordVisit(pregnancyId: string, input: VisitInput): Promise<AntenatalVisit> {
  const { data, error } = await getSupabase().rpc('record_antenatal_visit', {
    p_pregnancy_id: pregnancyId,
    p_visited_at: input.visitedAt ?? undefined,
    p_weight_kg: input.weightKg ?? undefined,
    p_systolic_bp: input.systolicBp ?? undefined,
    p_diastolic_bp: input.diastolicBp ?? undefined,
    p_fundal_height_cm: input.fundalHeightCm ?? undefined,
    p_fetal_heart_rate: input.fetalHeartRate ?? undefined,
    p_fetal_presentation: input.fetalPresentation ?? undefined,
    p_fetal_movements: input.fetalMovements ?? undefined,
    p_edema: input.edema ?? undefined,
    p_notes: text(input.notes) ?? undefined,
    p_next_visit_date: input.nextVisitDate ?? undefined,
    p_encounter_id: input.encounterId ?? undefined,
    p_risk_level: input.riskLevel ?? undefined,
    p_urine_protein: input.urineProtein ?? undefined,
  })
  if (error) throw toServiceError(error)
  return { ...data, author_name: null }
}

/** Termine le passage au poste de consultation (après la CPN). */
export async function completeTicket(ticketId: string): Promise<void> {
  const { error } = await getSupabase().rpc('complete_ticket', { p_ticket_id: ticketId })
  if (error) throw toServiceError(error)
}

export interface AdmissionInput {
  roomId: string | null
  admittedAt: string | null
  laborStartedAt: string | null
  notes: string
  /** Seulement si la patiente n'a pas de grossesse suivie : elle est créée à l'admission. */
  lmpDate: string | null
  expectedDueDate: string | null
  estimatedWeeks: number | null
  gravida: number | null
  parity: number | null
}

export async function admitForDelivery(patientId: string, facilityId: string, input: AdmissionInput): Promise<Delivery> {
  const { data, error } = await getSupabase().rpc('admit_for_delivery', {
    p_patient_id: patientId,
    p_facility_id: facilityId,
    p_room_id: input.roomId ?? undefined,
    p_admitted_at: input.admittedAt ?? undefined,
    p_labor_started_at: input.laborStartedAt ?? undefined,
    p_notes: text(input.notes) ?? undefined,
    p_lmp_date: input.lmpDate ?? undefined,
    p_expected_due_date: input.expectedDueDate ?? undefined,
    p_gravida: input.gravida ?? undefined,
    p_parity: input.parity ?? undefined,
    p_estimated_weeks: input.estimatedWeeks ?? undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

export interface LaborInput {
  roomId: string | null
  laborStartedAt: string | null
  notes: string
}

export async function updateLabor(id: string, expectedUpdatedAt: string, input: LaborInput): Promise<Delivery> {
  const { data, error } = await getSupabase().rpc('update_labor', {
    p_delivery_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_room_id: input.roomId as string,
    p_labor_started_at: input.laborStartedAt as string,
    p_notes: text(input.notes) as string,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelAdmission(id: string, type: CancelType, reason: string): Promise<Delivery> {
  const { data, error } = await getSupabase().rpc('cancel_delivery_admission', { p_delivery_id: id, p_type: type, p_reason: reason })
  if (error) throw toServiceError(error)
  return data
}

/** Un enfant tel que la base l'attend (clés en snake_case, heure locale « 2026-12-13T08:30 »). */
export interface NewbornPayload {
  born_at: string
  sex: string
  outcome: string
  stillbirth_type?: string
  presentation?: string
  birth_weight_g: number
  length_cm?: number
  head_circumference_cm?: number
  apgar_1?: number
  apgar_5?: number
  apgar_10?: number
  resuscitation: boolean
  notes?: string
}

export interface DeliveryInput {
  mode: DeliveryMode
  newborns: NewbornPayload[]
  gestationalAgeWeeks: number | null
  placeOfBirth: PlaceOfBirth
  surgeryId: string | null
  bloodLossMl: number | null
  perineum: Perineum | null
  oxytocinGiven: boolean | null
  placentaComplete: boolean | null
  complications: string
  notes: string
  deliveredBy: string | null
}

export async function recordDelivery(id: string, expectedUpdatedAt: string, input: DeliveryInput): Promise<Delivery> {
  const { data, error } = await getSupabase().rpc('record_delivery', {
    p_delivery_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_delivery_mode: input.mode,
    p_newborns: input.newborns as unknown as never,
    p_gestational_age_weeks: input.gestationalAgeWeeks as number,
    p_place_of_birth: input.placeOfBirth,
    p_surgery_id: input.surgeryId ?? undefined,
    p_blood_loss_ml: input.bloodLossMl ?? undefined,
    p_perineum: input.perineum ?? undefined,
    p_oxytocin_given: input.oxytocinGiven ?? undefined,
    p_placenta_complete: input.placentaComplete ?? undefined,
    p_complications: text(input.complications) ?? undefined,
    p_notes: text(input.notes) ?? undefined,
    p_delivered_by: input.deliveredBy ?? undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

export interface DischargeInput {
  destination: DischargeDestination
  newbornOutcomes: { newborn_id: string; outcome: NewbornOutcome }[]
  dischargedAt: string | null
  notes: string
}

export async function dischargeDelivery(id: string, expectedUpdatedAt: string, input: DischargeInput): Promise<Delivery> {
  const { data, error } = await getSupabase().rpc('discharge_delivery', {
    p_delivery_id: id,
    p_expected_updated_at: expectedUpdatedAt,
    p_destination: input.destination,
    p_newborn_outcomes: input.newbornOutcomes as unknown as never,
    p_discharged_at: input.dischargedAt ?? undefined,
    p_notes: text(input.notes) ?? undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Décès de la mère, ou d'un nouveau-né (newbornId), déclaré par erreur. */
export async function correctDeath(id: string, input: { version: string; reason: string; outcome: string; newbornId?: string }): Promise<DeathCorrectionResult> {
  const { data, error } = await getSupabase().rpc('correct_delivery_death', {
    p_delivery_id: id, p_expected_updated_at: input.version, p_reason: input.reason, p_outcome: input.outcome, p_newborn_id: input.newbornId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as DeathCorrectionResult
}

/** Corrige la voie basse (simple ou assistée) tant que le forfait n'est pas facturé ; un avenant trace la correction. */
export async function correctDeliveryMode(id: string, expectedUpdatedAt: string, mode: 'VAGINAL' | 'ASSISTED', reason: string): Promise<Delivery> {
  const { data, error } = await getSupabase().rpc('correct_delivery_mode', {
    p_delivery_id: id, p_expected_updated_at: expectedUpdatedAt, p_delivery_mode: mode, p_reason: reason,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function addAddendum(document: AddendumDocument, documentId: string, content: string): Promise<void> {
  const { error } = await getSupabase().rpc('add_maternity_addendum', {
    p_document: document, p_document_id: documentId, p_content: content,
  })
  if (error) throw toServiceError(error)
}
