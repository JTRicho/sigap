import { toServiceError } from '@/core/data/serviceError'
import { readAll } from '@/core/data/readAll'
import { getSupabase } from '@/core/supabase/client'
import type { CashSession, CatalogItem, Invoice } from '@/modules/cash/types'
import type { CareType, RoomType } from '@/modules/hospitalization/types'
import type { ChangeEntry, Insurer, InsurerReceivable, RenewalAttestation, ServiceFamily, SessionSummary } from '../types'

const SESSION_SELECT = `*,
  cashier:profiles!cash_sessions_cashier_id_fkey(display_name),
  closer:profiles!cash_sessions_closed_by_fkey(display_name),
  validator:profiles!cash_sessions_validated_by_fkey(display_name),
  register:cash_registers!cash_sessions_register_same_facility(name)`

type SessionRow = CashSession & {
  cashier: { display_name: string } | null
  closer: { display_name: string } | null
  validator: { display_name: string } | null
  register: { name: string } | null
}

function toSummary(row: SessionRow): SessionSummary {
  const { cashier, closer, validator, register, ...session } = row
  return {
    ...session,
    cashier_name: cashier?.display_name ?? '',
    register_name: register?.name ?? 'Caisse',
    closed_by_name: closer?.display_name ?? null,
    validated_by_name: validator?.display_name ?? null,
  }
}

/**
 * Sessions à suivre : toutes celles ouvertes ou à valider (sans limite, aucune ne doit disparaître),
 * puis les validées des 30 derniers jours (les 100 plus récentes).
 * La base ne montre que les sessions que l'utilisateur a le droit de contrôler.
 */
export async function listSessions(): Promise<SessionSummary[]> {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString()
  const [pending, validated] = await Promise.all([
    getSupabase().from('cash_sessions').select(SESSION_SELECT)
      .in('status', ['OPEN', 'CLOSED'])
      .order('opened_at', { ascending: true }),
    getSupabase().from('cash_sessions').select(SESSION_SELECT)
      .eq('status', 'VALIDATED')
      .gte('validated_at', since)
      .order('validated_at', { ascending: false })
      .limit(100),
  ])
  if (pending.error) throw toServiceError(pending.error)
  if (validated.error) throw toServiceError(validated.error)
  return [...(pending.data as unknown as SessionRow[]), ...(validated.data as unknown as SessionRow[])].map(toSummary)
}

export async function getSession(sessionId: string): Promise<SessionSummary | null> {
  const { data, error } = await getSupabase()
    .from('cash_sessions')
    .select(SESSION_SELECT)
    .eq('id', sessionId)
    .maybeSingle()
  if (error) throw toServiceError(error)
  return data ? toSummary(data as unknown as SessionRow) : null
}

export async function validateSession(sessionId: string, notes: string): Promise<CashSession> {
  const { data, error } = await getSupabase().rpc('validate_cash_session', {
    p_session_id: sessionId,
    p_notes: notes.trim() || undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function forceCloseSession(sessionId: string, countedCash: number, reason: string): Promise<CashSession> {
  const { data, error } = await getSupabase().rpc('force_close_cash_session', {
    p_session_id: sessionId,
    p_counted_cash: countedCash,
    p_reason: reason,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelInvoice(invoiceId: string, reason: string): Promise<Invoice> {
  const { data, error } = await getSupabase().rpc('cancel_invoice', {
    p_invoice_id: invoiceId,
    p_reason: reason,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Tout le catalogue, actes désactivés compris. */
export async function listFullCatalog(): Promise<CatalogItem[]> {
  return readAll((from, to) => getSupabase().from('service_catalog').select('*').order('category').order('name').order('id').range(from, to))
}

export interface CatalogItemInput {
  /** Vide pour un nouvel acte. */
  id?: string
  code: string
  name: string
  category: string
  /** null : le prix reste à fixer (admis seulement s'il l'était déjà). */
  unitPrice: number | null
  /** Tarif assuré (FCFA). */
  insuredPrice: number | null
  taxRate: number
  isActive: boolean
  /** Famille du catalogue (« 01-03 »). */
  familyCode?: string
  /** Date de modification lue : la base refuse (40001) si l'acte a changé entre-temps. */
  expectedUpdatedAt?: string
}

export async function saveCatalogItem(input: CatalogItemInput): Promise<CatalogItem> {
  const { data, error } = await getSupabase().rpc('save_catalog_item', {
    // Nouvel acte : p_id vide (null), pas absent, sinon la fonction est introuvable.
    p_id: input.id ?? (null as unknown as string),
    p_code: input.code,
    p_name: input.name,
    p_category: input.category,
    p_unit_price: input.unitPrice as number,
    p_insured_price: input.insuredPrice ?? undefined,
    p_tax_rate: input.taxRate,
    p_is_active: input.isActive,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_family_code: input.familyCode,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Familles de prestations, avec leur catégorie (référentiel commun à toutes les cliniques). */
export async function listServiceFamilies(): Promise<ServiceFamily[]> {
  const { data, error } = await getSupabase()
    .from('service_families')
    .select('code, name, group_code, group:service_groups(name)')
    .order('code')
  if (error) throw toServiceError(error)
  return data.map(({ group, ...f }) => ({ ...f, group_name: group.name }))
}

/** Prix d'une prestation saisi dans la liste. */
export interface ServicePriceInput {
  id: string
  unitPrice: number
  insuredPrice: number
  expectedUpdatedAt: string
}

/** Enregistre les prix de plusieurs prestations, tout ou rien (40001 si l'une a changé entre-temps). */
export async function saveServicePrices(prices: ServicePriceInput[]): Promise<number> {
  const { data, error } = await getSupabase().rpc('save_service_prices', {
    p_prices: prices.map((p) => ({ id: p.id, unit_price: p.unitPrice, insured_price: p.insuredPrice, expected_updated_at: p.expectedUpdatedAt })),
  })
  if (error) throw toServiceError(error)
  return data
}

/** Active ou désactive des prestations ; renvoie combien ont changé. */
export async function setServicesActive(ids: string[], active: boolean): Promise<number> {
  const { data, error } = await getSupabase().rpc('set_services_active', { p_service_ids: ids, p_active: active })
  if (error) throw toServiceError(error)
  return data
}

/** À quoi sert une prestation facturée d'office ou proposée à l'accueil (identifiant → usage). */
export async function listServiceUses(): Promise<Map<string, string>> {
  const sb = getSupabase()
  const [rooms, cares, emergency, deliveries, visits] = await Promise.all([
    sb.from('room_night_rates').select('service_catalog_id'),
    sb.from('care_rates').select('service_catalog_id'),
    sb.from('emergency_rates').select('service_catalog_id'),
    sb.from('delivery_forfaits').select('service_catalog_id'),
    sb.from('visit_types').select('service_catalog_id').eq('is_active', true),
  ])
  const uses = new Map<string, string>()
  for (const [result, use] of [
    [rooms, 'nuits d’hospitalisation'],
    [cares, 'soins donnés aux patients'],
    [emergency, 'passages aux urgences'],
    [deliveries, 'accouchements'],
    [visits, 'types de venue de l’accueil'],
  ] as const) {
    if (result.error) throw toServiceError(result.error)
    for (const row of result.data) if (row.service_catalog_id) {
      const known = uses.get(row.service_catalog_id)
      if (!known?.includes(use)) uses.set(row.service_catalog_id, known ? `${known}, ${use}` : use)
    }
  }
  return uses
}

/** Historique des prix d'un acte (date, heure, auteur, avant / après). */
export async function catalogItemHistory(serviceId: string): Promise<ChangeEntry[]> {
  const { data, error } = await getSupabase().rpc('catalog_item_history', { p_service_id: serviceId })
  if (error) throw toServiceError(error)
  return (data ?? []) as ChangeEntry[]
}

/** Assureurs (actifs et suspendus), avec leurs taux habituels. */
export async function listInsurers(): Promise<Insurer[]> {
  const { data, error } = await getSupabase()
    .from('insurers')
    .select('*, rates:insurer_default_rates(category, coverage_rate)')
    .order('name')
  if (error) throw toServiceError(error)
  return data.map(({ rates, ...i }) => ({
    ...i,
    rates: Object.fromEntries(((rates ?? []) as { category: string; coverage_rate: number }[]).map((r) => [r.category, Number(r.coverage_rate)])),
  })) as Insurer[]
}

export interface InsurerInput {
  id?: string
  code: string
  name: string
  correspondentName: string
  correspondentPhone: string
  correspondentEmail: string
  address: string
  phone: string
  email: string
  isActive: boolean
  /** Tous les taux habituels (une catégorie absente n'est pas couverte). */
  rates: Record<string, number>
  expectedUpdatedAt?: string
}

const opt = (v: string) => (v.trim() === '' ? undefined : v.trim())

export async function saveInsurer(input: InsurerInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_insurer', {
    // Nouvel assureur : p_id vide (null), pas absent, sinon la fonction est introuvable.
    p_id: input.id ?? (null as unknown as string),
    p_code: input.code.trim().toUpperCase(),
    p_name: input.name.trim(),
    p_correspondent_name: opt(input.correspondentName),
    p_correspondent_phone: opt(input.correspondentPhone),
    p_correspondent_email: opt(input.correspondentEmail),
    p_address: opt(input.address),
    p_phone: opt(input.phone),
    p_email: opt(input.email),
    p_is_active: input.isActive,
    p_default_rates: input.rates,
    p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

export async function insurerHistory(insurerId: string): Promise<ChangeEntry[]> {
  const { data, error } = await getSupabase().rpc('insurer_history', { p_insurer_id: insurerId })
  if (error) throw toServiceError(error)
  return (data ?? []) as ChangeEntry[]
}

/** Montants dus par chaque assureur (factures non annulées), sur une période facultative. */
export async function insurerReceivables(from: string, to: string): Promise<InsurerReceivable[]> {
  const { data, error } = await getSupabase().rpc('insurer_receivables', {
    p_from: from || undefined,
    p_to: to || undefined,
  })
  if (error) throw toServiceError(error)
  return (data ?? []) as InsurerReceivable[]
}

/** Acte du catalogue choisi pour chaque catégorie de chambre et chaque type de soin. */
export interface HospitalRates {
  rooms: Partial<Record<RoomType, string>>
  cares: Partial<Record<CareType, string>>
  /** Consultation d'urgence. */
  emergency?: string
}

export async function getHospitalRates(): Promise<HospitalRates> {
  const [rooms, cares, emergency] = await Promise.all([
    getSupabase().from('room_night_rates').select('room_type, service_catalog_id'),
    getSupabase().from('care_rates').select('care_type, service_catalog_id'),
    getSupabase().from('emergency_rates').select('service_catalog_id').maybeSingle(),
  ])
  if (rooms.error) throw toServiceError(rooms.error)
  if (cares.error) throw toServiceError(cares.error)
  if (emergency.error) throw toServiceError(emergency.error)
  return {
    rooms: Object.fromEntries(rooms.data.map((r) => [r.room_type, r.service_catalog_id])),
    cares: Object.fromEntries(cares.data.map((r) => [r.care_type, r.service_catalog_id])),
    emergency: emergency.data?.service_catalog_id,
  }
}

export async function setRoomRate(type: RoomType, serviceId: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_room_night_rate', { p_room_type: type, p_service_catalog_id: serviceId })
  if (error) throw toServiceError(error)
}

export async function setEmergencyRate(serviceId: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_emergency_rate', { p_service_catalog_id: serviceId })
  if (error) throw toServiceError(error)
}

export async function setCareRate(type: CareType, serviceId: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_care_rate', { p_care_type: type, p_service_catalog_id: serviceId })
  if (error) throw toServiceError(error)
}

/** Dérogations sur attestation : en cours, ou toutes celles des 90 derniers jours. */
export async function listRenewalAttestations(activeOnly: boolean): Promise<RenewalAttestation[]> {
  const { data, error } = await getSupabase().rpc('renewal_attestations', { p_active_only: activeOnly })
  if (error) throw toServiceError(error)
  return (data ?? []).map((r) => ({ ...r, insurer_amount: Number(r.insurer_amount) })) as RenewalAttestation[]
}

/** Retire une dérogation : les factures suivantes reviennent au tarif non assuré. */
export async function withdrawAttestation(id: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('withdraw_renewal_attestation', { p_attestation_id: id, p_reason: reason.trim() })
  if (error) throw toServiceError(error)
}
