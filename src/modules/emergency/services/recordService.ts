import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { DeathCorrectionResult } from '@/modules/hospitalization/components/deathCorrectionRules'
import type { UsedProduct } from '@/modules/hospitalization/services/careService'
import type { CareType, Option, ProductSource, UnlinkedAdministration } from '@/modules/hospitalization/types'
import type { Patient } from '@/modules/patients/types'
import type {
  Care, EmergencyBilling, Outcome, PastVisit, PendingOrder, Triage, Visit, VisitConsultation, VisitRecord, VisitResult, VisitVersion,
} from '../types'

type Name = { display_name: string } | null
const opt = (v: string | undefined) => (v === undefined || v.trim() === '' ? undefined : v)
const version = (v: VisitVersion) => ({ p_visit_id: v.id, p_expected_updated_at: v.updatedAt })

export async function getRecord(visitId: string): Promise<VisitRecord | null> {
  const supabase = getSupabase()
  const { data, error } = await supabase.from('emergency_visits').select('*, '
    + 'patient:patients!emergency_visits_patient_same_org(*), '
    + 'admission:admissions!emergency_visits_admission(id, admission_number, status), '
    + 'registrar:profiles!emergency_visits_registered_by_fkey(display_name), '
    + 'carer:profiles!emergency_visits_care_started_by_fkey(display_name), '
    + 'decider:profiles!emergency_visits_outcome_by_fkey(display_name), '
    + 'leaver:profiles!emergency_visits_departed_by_fkey(display_name), '
    + 'corrector:profiles!emergency_visits_death_corrected_by_fkey(display_name), '
    + 'canceller:profiles!emergency_visits_cancelled_by_fkey(display_name)')
    .eq('id', visitId).maybeSingle()
  if (error) throw toServiceError(error)
  if (!data) return null
  const { patient, admission, registrar, carer, decider, leaver, corrector, canceller, ...visit } = data as unknown as Visit & {
    patient: Patient; admission: VisitRecord['admission']; registrar: Name; carer: Name; decider: Name; leaver: Name; corrector: Name; canceller: Name
  }
  const [triages, consultations] = await Promise.all([
    supabase.from('emergency_triages').select('*, author:profiles!emergency_triages_triaged_by_fkey(display_name)')
      .eq('visit_id', visitId).order('triaged_at', { ascending: false }),
    supabase.from('consultations')
      .select('id, consultation_number, encounter_id, status, consultation_date, doctor_id, doctor:profiles!consultations_doctor_id_fkey(display_name)')
      .in('encounter_id', [visit.encounter_id, ...visit.previous_encounter_ids]).order('consultation_date', { ascending: false }),
  ])
  if (triages.error) throw toServiceError(triages.error)
  if (consultations.error) throw toServiceError(consultations.error)
  return {
    visit, patient, admission,
    registeredByName: registrar?.display_name ?? null,
    careStartedByName: carer?.display_name ?? null,
    outcomeByName: decider?.display_name ?? null,
    departedByName: leaver?.display_name ?? null,
    deathCorrectedByName: corrector?.display_name ?? null,
    cancelledByName: canceller?.display_name ?? null,
    triages: (triages.data as unknown as (Triage & { author: Name })[]).map(({ author, ...t }) => ({ ...t, authorName: author?.display_name ?? null })),
    consultations: (consultations.data as unknown as (VisitConsultation & { doctor: Name })[])
      .map(({ doctor, ...c }) => ({ ...c, doctorName: doctor?.display_name ?? null })),
  }
}

/** Passages d'un patient, du plus récent au plus ancien. */
export async function getVisitOfEncounter(encounterId: string): Promise<{ id: string; allergies: string | null } | null> {
  const { data, error } = await getSupabase().from('emergency_visits').select('id, allergies')
    .or(`encounter_id.eq.${encounterId},previous_encounter_ids.cs.{${encounterId}}`).limit(1).maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

export async function listForPatient(patientId: string): Promise<PastVisit[]> {
  const { data, error } = await getSupabase().from('emergency_visits').select('id, visit_number, status, outcome, arrived_at, reason')
    .eq('patient_id', patientId).order('arrived_at', { ascending: false }).limit(20)
  if (error) throw toServiceError(error)
  return data as PastVisit[]
}

export async function getBilling(visitId: string): Promise<EmergencyBilling> {
  const { data, error } = await getSupabase().rpc('emergency_billing', { p_visit_id: visitId })
  if (error) throw toServiceError(error)
  return data as unknown as EmergencyBilling
}

/** Médecins qui peuvent donner un ordre aux urgences. */
export async function listDoctors(facilityId: string): Promise<Option[]> {
  const { data, error } = await getSupabase().rpc('emergency_doctors', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data.map((d) => ({ id: d.user_id, name: d.display_name }))
}

// ---------------------------------------------------------------------------
// Passage
// ---------------------------------------------------------------------------
export async function startCare(visit: VisitVersion): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('start_emergency_care', version(visit))
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

/** Nouvelle consultation pendant le même passage, la précédente étant signée. */
export async function restartConsultation(visit: VisitVersion): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('restart_emergency_consultation', version(visit))
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

export async function updateVisit(visit: VisitVersion, input: { location: string; inObservation: boolean; allergies: string }): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('update_emergency_visit', {
    ...version(visit), p_location: input.location, p_in_observation: input.inObservation, p_allergies: input.allergies,
  })
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

export interface OutcomeInput {
  outcome: Outcome
  notes: string
  destination?: string
  diedAt?: string
  /** Demande d'hospitalisation ; absente si une demande existe déjà. */
  admission?: { serviceId: string; doctorId: string; reason: string }
}

export async function decideOutcome(visit: VisitVersion, input: OutcomeInput): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('decide_emergency_outcome', {
    ...version(visit), p_outcome: input.outcome, p_notes: opt(input.notes), p_destination: opt(input.destination), p_died_at: input.diedAt,
    p_service_id: input.admission?.serviceId, p_attending_doctor_id: input.admission?.doctorId, p_admission_reason: input.admission?.reason,
  })
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

export async function revokeOutcome(visit: VisitVersion, reason: string): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('revoke_emergency_outcome', { ...version(visit), p_reason: reason })
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

/** Décès déclaré par erreur : « outcome » seulement si le patient est déjà parti. */
export async function correctDeath(visit: VisitVersion, input: { reason: string; outcome: string; destination: string }): Promise<DeathCorrectionResult> {
  const { data, error } = await getSupabase().rpc('correct_emergency_death', {
    ...version(visit), p_reason: input.reason, p_outcome: opt(input.outcome), p_destination: opt(input.destination),
  })
  if (error) throw toServiceError(error)
  return data as unknown as DeathCorrectionResult
}

export async function confirmDeparture(visit: VisitVersion, at?: string): Promise<VisitResult> {
  const { data, error } = await getSupabase().rpc('confirm_emergency_departure', { ...version(visit), p_departed_at: at })
  if (error) throw toServiceError(error)
  return data as unknown as VisitResult
}

// ---------------------------------------------------------------------------
// Soins
// ---------------------------------------------------------------------------
export async function listCares(visitId: string): Promise<Care[]> {
  const { data, error } = await getSupabase().from('emergency_cares').select('*, '
    + 'orderer:profiles!emergency_cares_ordered_by_fkey(display_name), performer:profiles!emergency_cares_performed_by_fkey(display_name), '
    + 'products:emergency_care_products(administration:pharmacy_administrations(quantity, product:pharmacy_products(name)))')
    .eq('visit_id', visitId).order('ordered_at', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw toServiceError(error)
  type Row = Omit<Care, 'products'> & {
    orderer: Name; performer: Name; products: { administration: { quantity: number; product: { name: string } | null } | null }[]
  }
  return (data as unknown as Row[]).map(({ orderer, performer, products, ...c }) => ({
    ...c, orderedByName: orderer?.display_name ?? null, performedByName: performer?.display_name ?? null,
    products: products.flatMap(({ administration: a }) => (a?.product ? [{ name: a.product.name, quantity: a.quantity }] : [])),
  }))
}

/** Ordres oraux qui attendent la réponse de ce médecin, même après le départ du patient. */
export async function listPendingOrders(doctorId: string): Promise<PendingOrder[]> {
  const { data, error } = await getSupabase().from('emergency_cares')
    .select('id, visit_id, label, performed_at, visit:emergency_visits!emergency_cares_visit(patient:patients!emergency_visits_patient_same_org(last_name, first_name))')
    .eq('ordered_by', doctorId).eq('verbal_status', 'PENDING').eq('status', 'DONE').order('performed_at')
  if (error) throw toServiceError(error)
  type Row = { id: string; visit_id: string; label: string; performed_at: string; visit: { patient: { last_name: string; first_name: string } | null } | null }
  return (data as unknown as Row[]).map((r) => ({
    id: r.id, visitId: r.visit_id, label: r.label, performedAt: r.performed_at,
    patientName: r.visit?.patient ? `${r.visit.patient.last_name} ${r.visit.patient.first_name}` : 'patient',
  }))
}

/** Produits donnés pendant le passage et notés seulement dans la pharmacie. */
export async function listUnlinked(visitId: string): Promise<UnlinkedAdministration[]> {
  const { data, error } = await getSupabase().rpc('emergency_unlinked_administrations', { p_visit_id: visitId })
  if (error) throw toServiceError(error)
  return data
}

export interface CareOrderInput {
  type: CareType
  label: string
  productId?: string
  dose?: string
  route?: string
}

export async function orderCare(input: CareOrderInput & {
  visitId: string; instructions: string; requestId: string; confirmDuplicate: boolean
}): Promise<void> {
  const { error } = await getSupabase().rpc('order_emergency_care', {
    p_visit_id: input.visitId, p_care_type: input.type, p_label: input.label, p_product_id: input.productId, p_dose: opt(input.dose),
    p_route: opt(input.route), p_instructions: opt(input.instructions), p_request_id: input.requestId, p_confirm_duplicate: input.confirmDuplicate,
  })
  if (error) throw toServiceError(error)
}

/** Ce qui a été fait : heure, résultat, produits, écart expliqué. */
export interface PerformedInput {
  performedAt?: string
  result?: string
  source?: ProductSource
  products?: UsedProduct[]
  note: string
  overrideReason?: string
  requestId: string
}
const performedArgs = (i: PerformedInput) => ({
  p_performed_at: i.performedAt, p_result: opt(i.result), p_product_source: i.source, p_products: i.products?.length ? i.products : undefined,
  p_note: opt(i.note), p_override_reason: opt(i.overrideReason), p_request_id: i.requestId,
})

export async function recordCare(input: PerformedInput & { careId: string; done: boolean; doseGiven?: string; notDoneReason?: string }): Promise<void> {
  const { error } = await getSupabase().rpc('record_emergency_care', {
    p_care_id: input.careId, p_outcome: input.done ? 'DONE' : 'NOT_DONE', p_dose_given: opt(input.doseGiven),
    p_not_done_reason: opt(input.notDoneReason), ...performedArgs(input),
  })
  if (error) throw toServiceError(error)
}

/** Soin déjà fait sur l'ordre oral d'un médecin nommé. */
export async function recordVerbalCare(input: PerformedInput & CareOrderInput & { visitId: string; doctorId: string }): Promise<void> {
  const { error } = await getSupabase().rpc('record_verbal_emergency_care', {
    p_visit_id: input.visitId, p_doctor_id: input.doctorId, p_care_type: input.type, p_label: input.label, p_product_id: input.productId,
    p_dose: opt(input.dose), p_route: opt(input.route), ...performedArgs(input),
  })
  if (error) throw toServiceError(error)
}

export async function answerVerbalCare(care: VisitVersion, confirmed: boolean, note: string): Promise<void> {
  const { error } = await getSupabase().rpc('answer_verbal_emergency_care', {
    p_care_id: care.id, p_expected_updated_at: care.updatedAt, p_confirmed: confirmed, p_note: opt(note),
  })
  if (error) throw toServiceError(error)
}

/** Le médecin annule un soin pas encore noté ; l'auteur signale un soin noté par erreur. */
export async function closeCare(care: VisitVersion, action: 'cancel' | 'error', reason: string): Promise<void> {
  const args = { p_care_id: care.id, p_expected_updated_at: care.updatedAt, p_reason: reason }
  const { error } = await (action === 'cancel'
    ? getSupabase().rpc('cancel_emergency_care', args) : getSupabase().rpc('mark_emergency_care_error', args))
  if (error) throw toServiceError(error)
}
