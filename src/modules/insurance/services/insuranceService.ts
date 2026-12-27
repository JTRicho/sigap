import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { CardDraft, InsuranceStatus, InsurerOption, PatientCard, Rates } from '../types'

type RateRow = { category: string; coverage_rate: number }

function toRates(rows: RateRow[] | null): Rates {
  return Object.fromEntries((rows ?? []).map((r) => [r.category, Number(r.coverage_rate)]))
}

/** Taux saisis → objet envoyé à la base (catégories vides ignorées). */
export function draftRates(draft: CardDraft): Rates {
  const out: Rates = {}
  for (const [category, raw] of Object.entries(draft.rates)) {
    if (raw.trim() !== '') out[category] = Number(raw.replace(',', '.'))
  }
  return out
}

const empty = (value: string) => (value.trim() === '' ? undefined : value.trim())

/** Assureurs de l'organisation (actifs et suspendus), avec leurs taux habituels. */
export async function listInsurers(): Promise<InsurerOption[]> {
  const { data, error } = await getSupabase()
    .from('insurers')
    .select('id, code, name, is_active, rates:insurer_default_rates(category, coverage_rate)')
    .order('name')
  if (error) throw toServiceError(error)
  return data.map((i) => ({ ...i, rates: toRates(i.rates as RateRow[]) }))
}

/** État de l'assurance du patient aujourd'hui (bandeau de l'accueil). */
export async function getInsuranceStatus(patientId: string): Promise<InsuranceStatus | null> {
  const { data, error } = await getSupabase().rpc('patient_insurance_status', { p_patient_id: patientId })
  if (error) throw toServiceError(error)
  return ((data ?? [])[0] as InsuranceStatus | undefined) ?? null
}

/** Toutes les cartes du patient, la plus récente d'abord. */
export async function listPatientCards(patientId: string): Promise<PatientCard[]> {
  const { data, error } = await getSupabase()
    .from('patient_insurances')
    .select('*, insurer:insurers(code, name), rates:patient_insurance_rates(category, coverage_rate)')
    .eq('patient_id', patientId)
    .order('created_at', { ascending: false })
  if (error) throw toServiceError(error)
  return data.map((c) => ({ ...c, rates: toRates(c.rates as RateRow[]) })) as PatientCard[]
}

/** Nouvelle carte (le patient devient assuré) ; replacesId = carte en cours qu'elle remplace. */
export async function addCard(patientId: string, draft: CardDraft, replacesId?: string): Promise<void> {
  const { error } = await getSupabase().rpc('add_patient_insurance', {
    p_patient_id: patientId,
    p_insurer_id: draft.insurerId,
    p_card_number: draft.cardNumber.trim(),
    p_valid_from: draft.validFrom,
    p_valid_to: draft.validTo,
    p_policy_number: empty(draft.policyNumber),
    p_subscriber_name: empty(draft.subscriberName),
    p_rates: draftRates(draft),
    p_replaces_id: replacesId,
  })
  if (error) throw toServiceError(error)
}

/** Correction d'une carte encore jamais facturée (même assureur). */
export async function updateCard(card: PatientCard, draft: CardDraft): Promise<void> {
  const { error } = await getSupabase().rpc('update_patient_insurance', {
    p_insurance_id: card.id,
    p_expected_updated_at: card.updated_at,
    p_card_number: draft.cardNumber.trim(),
    p_valid_from: draft.validFrom,
    p_valid_to: draft.validTo,
    p_policy_number: empty(draft.policyNumber),
    p_subscriber_name: empty(draft.subscriberName),
    p_rates: draftRates(draft),
  })
  if (error) throw toServiceError(error)
}

/** Annulation d'une carte saisie par erreur (l'ancienne carte reprend, s'il y en a une). */
export async function cancelCard(card: PatientCard, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_patient_insurance', {
    p_insurance_id: card.id,
    p_expected_updated_at: card.updated_at,
    p_reason: reason.trim(),
  })
  if (error) throw toServiceError(error)
}

/** Assuré / non assuré (une carte reste enregistrée mais n'est plus appliquée). */
export async function setInsuranceType(patientId: string, expectedUpdatedAt: string, type: 'INSURED' | 'UNINSURED'): Promise<void> {
  const { error } = await getSupabase().rpc('set_patient_insurance_type', {
    p_patient_id: patientId,
    p_expected_updated_at: expectedUpdatedAt,
    p_insurance_type: type,
  })
  if (error) throw toServiceError(error)
}

/** Taux déjà saisis pour une police chez un assureur (carte la plus récente), sinon null. */
export interface PolicyRates {
  patientCount: number
  rates: Rates
  subscriberName: string | null
}

export async function getPolicyRates(insurerId: string, policyNumber: string): Promise<PolicyRates | null> {
  const { data, error } = await getSupabase().rpc('policy_rates', { p_insurer_id: insurerId, p_policy_number: policyNumber })
  if (error) throw toServiceError(error)
  const row = (data ?? [])[0] as { patient_count: number; rates: Record<string, number> | null; subscriber_name: string | null } | undefined
  if (!row) return null
  return {
    patientCount: row.patient_count,
    rates: Object.fromEntries(Object.entries(row.rates ?? {}).map(([k, v]) => [k, Number(v)])),
    subscriberName: row.subscriber_name,
  }
}

/** Note l'attestation de renouvellement d'une carte expirée (tarif assuré maintenu 30 jours au plus). */
export async function recordAttestation(insuranceId: string, reference: string, attestedOn: string): Promise<void> {
  const { error } = await getSupabase().rpc('record_renewal_attestation', {
    p_insurance_id: insuranceId,
    p_reference: reference.trim(),
    p_attested_on: attestedOn,
  })
  if (error) throw toServiceError(error)
}
