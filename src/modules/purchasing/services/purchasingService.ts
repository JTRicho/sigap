import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Json } from '@/core/supabase/database.types'
import { OPEN_STATUSES, parseWhole } from '../components/purchasingChecks'
import type {
  AdviseRequestInput, Approval, ApprovalRow, Capacity, DecideRequestInput, GeneralSupplierInput, HealthProduct, LastPrice, MedicalAdvice, PriceRequestInput, PurchaseNeed, PurchaseRequest, PurchasingSettings,
  RequestAction, RequestDetail, RequestItemRow, RequestLineInput, RequestRow, RequestView, ReturnRequestInput, ServiceOption, StoreNeed, SubmitRequestInput, SupplierRow,
  UpdateRequestInput,
} from '../types'

/** Nombre de demandes lues au plus dans une liste. */
export const REQUESTS_LIMIT = 200

export function toError(error: Parameters<typeof toServiceError>[0]): ServiceError {
  // 23505 : doublon (« Un fournisseur porte déjà ce nom »…), rédigé par la base.
  return error.code === '23505' ? new ServiceError(error.message, error.code) : toServiceError(error)
}

/** Texte vide → absent. */
function opt(value: string): string | undefined {
  const t = value.trim()
  return t === '' ? undefined : t
}

const REQUEST_SELECT = '*, '
  + 'service:services!purchase_requests_service_id_fkey(name), '
  + 'requester:profiles!purchase_requests_requested_by_fkey(display_name), '
  + 'pricer:profiles!purchase_requests_priced_by_fkey(display_name), '
  + 'ender:profiles!purchase_requests_ended_by_fkey(display_name), '
  + 'items:purchase_request_items!purchase_request_items_facility(id), '
  + 'approvals:purchase_approvals!purchase_approvals_request(capacity, decision, round, decided_by, purchase_order_id)'

type RequestJoin = RequestRow & {
  service: { name: string } | null
  requester: { display_name: string } | null
  pricer: { display_name: string } | null
  ender: { display_name: string } | null
  items: { id: string }[]
  approvals: PurchaseRequest['approvals']
}

type Missing = Pick<PurchaseRequest, 'missing' | 'action' | 'requested_by_direction'>

function toRequest({ service, requester, pricer, ender, items, ...r }: RequestJoin, missing?: Missing): PurchaseRequest {
  return {
    ...r,
    service_name: service?.name ?? null,
    requested_by_name: requester?.display_name ?? null,
    priced_by_name: pricer?.display_name ?? null,
    ended_by_name: ender?.display_name ?? null,
    item_count: items.length,
    missing: missing?.missing ?? [],
    action: missing?.action ?? null,
    requested_by_direction: missing?.requested_by_direction ?? false,
  }
}

/** Qui doit encore se prononcer, et ce que la personne peut faire : seule la base connaît tous les droits. */
async function readMissing(ids: string[]): Promise<Map<string, Missing>> {
  if (ids.length === 0) return new Map()
  const { data, error } = await getSupabase().rpc('purchase_missing_approvals', { p_request_ids: ids })
  if (error) throw toServiceError(error)
  return new Map(data.map((m) => [m.request_id, { missing: m.missing as Capacity[], action: m.action as RequestAction | null, requested_by_direction: m.requested_by_direction }]))
}

/** Demandes visibles de l'établissement (la base ne rend que celles que la personne peut lire). */
export async function listRequests(input: { facilityId: string; view: RequestView; since: string; mineOnly: string | null }): Promise<PurchaseRequest[]> {
  let query = getSupabase().from('purchase_requests').select(REQUEST_SELECT).eq('facility_id', input.facilityId)
  if (input.mineOnly) query = query.eq('requested_by', input.mineOnly)
  if (input.view === 'ENDED') {
    query = query.not('status', 'in', `(${OPEN_STATUSES.join(',')})`)
      // updated_at et non ended_at, vide sur un refus ; une demande terminée ne change plus. Heure du Bénin.
      .gte('updated_at', `${input.since}T00:00:00+01:00`).order('updated_at', { ascending: false })
  } else {
    // URGENT avant NORMAL (ordre alphabétique inverse), puis les plus anciennes.
    query = query.in('status', input.view === 'TO_DECIDE' ? ['SUBMITTED'] : input.view === 'TO_PRICE' ? ['TO_PRICE'] : [...OPEN_STATUSES])
      .order('priority', { ascending: false }).order('requested_at', { ascending: true })
  }
  const { data, error } = await query.limit(REQUESTS_LIMIT)
  if (error) throw toServiceError(error)
  const rows = data as unknown as RequestJoin[]
  const missing = await readMissing(rows.filter((r) => r.status === 'SUBMITTED' || r.status === 'TO_PRICE').map((r) => r.id))
  return rows.map((r) => toRequest(r, missing.get(r.id)))
}

const NOT_FOUND = 'Cette demande d’achat est introuvable, ou vous n’y avez pas accès.'

/** Demande avec ses articles (et ce qui est déjà commandé) et ses validations. */
export async function getRequest(id: string): Promise<RequestDetail> {
  // Adresse abîmée : inutile d'interroger la base, qui répondrait par une erreur technique.
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ServiceError(NOT_FOUND, 'P0002')
  const db = getSupabase()
  const [request, items, approvals, progress, missing] = await Promise.all([
    db.from('purchase_requests').select(REQUEST_SELECT).eq('id', id).maybeSingle(),
    db.from('purchase_request_items').select('*').eq('purchase_request_id', id).order('line_number'),
    db.from('purchase_approvals').select('*, decider:profiles!purchase_approvals_decided_by_fkey(display_name)')
      .eq('purchase_request_id', id).order('decided_at'),
    db.rpc('purchase_request_progress', { p_request_id: id }),
    readMissing([id]),
  ])
  if (request.error) throw toServiceError(request.error)
  if (!request.data) throw new ServiceError(NOT_FOUND, 'P0002')
  const failed = items.error ?? approvals.error ?? progress.error
  if (failed) throw toServiceError(failed)
  return {
    request: toRequest(request.data as unknown as RequestJoin, missing.get(id)),
    items: (items.data as RequestItemRow[]).map((i) => {
      const p = progress.data?.find((x) => x.request_item_id === i.id)
      return { ...i, quantity_ordered: p?.quantity_ordered ?? 0, quantity_left: p?.quantity_left ?? i.quantity }
    }),
    approvals: (approvals.data as unknown as (ApprovalRow & { decider: { display_name: string } | null })[])
      .map(({ decider, ...a }): Approval => ({ ...a, decided_by_name: decider?.display_name ?? null })),
  }
}

/**
 * Demandes récentes du même service ou du même demandeur (de même catégorie), pour repérer un achat
 * découpé en plusieurs demandes sous le seuil des devis, ou représenté après un refus.
 */
export async function listRelatedRequests(
  request: Pick<RequestRow, 'id' | 'facility_id' | 'medical' | 'service_id' | 'requested_by' | 'requested_at'>, days: number,
): Promise<PurchaseRequest[]> {
  const since = new Date(new Date(request.requested_at).getTime() - days * 86_400_000).toISOString()
  const same = [`requested_by.eq.${request.requested_by}`, ...(request.service_id ? [`service_id.eq.${request.service_id}`] : [])]
  const { data, error } = await getSupabase().from('purchase_requests').select(REQUEST_SELECT)
    .eq('facility_id', request.facility_id).eq('medical', request.medical).neq('id', request.id)
    .in('status', ['TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'CLOSED', 'REFUSED']).gte('requested_at', since).or(same.join(','))
    .order('requested_at', { ascending: false }).limit(50)
  if (error) throw toServiceError(error)
  return (data as unknown as RequestJoin[]).map((r) => toRequest(r))
}

function toLines(lines: RequestLineInput[]): Json {
  return lines.map((l) => (l.productId
    ? { product_id: l.productId, quantity: l.quantity, notes: opt(l.notes) ?? null }
    : {
      store_item_id: l.storeItemId, description: l.description.trim(), unit_label: opt(l.unitLabel) ?? null, quantity: l.quantity,
      notes: opt(l.notes) ?? null,
    }))
}

export async function submitRequest(input: SubmitRequestInput): Promise<RequestRow> {
  const { data, error } = await getSupabase().rpc('submit_purchase_request', {
    p_facility_id: input.facilityId,
    p_kind: input.kind,
    p_reason: input.reason,
    p_lines: toLines(input.lines),
    p_service_id: input.serviceId ?? undefined,
    p_needed_by: input.neededBy ?? undefined,
    p_priority: input.priority,
    p_submission_id: input.submissionId,
    p_medical: input.medical,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function updateRequest(input: UpdateRequestInput): Promise<RequestRow> {
  const { data, error } = await getSupabase().rpc('update_purchase_request', {
    p_id: input.id,
    p_reason: input.reason,
    p_lines: toLines(input.lines),
    // Obligatoires mais vides permis : le générateur de types ne sait pas le dire.
    p_service_id: input.serviceId as string,
    p_needed_by: input.neededBy as string,
    p_priority: input.priority,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_medical: input.medical,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelRequest(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_purchase_request', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function closeRequest(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('close_purchase_request', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function priceRequest(input: PriceRequestInput): Promise<RequestRow> {
  const { data, error } = await getSupabase().rpc('price_purchase_request', {
    p_id: input.id, p_expected_updated_at: input.expectedUpdatedAt,
    p_prices: input.prices.map((p) => ({ item_id: p.itemId, estimated_unit_price: p.unitPrice })),
  })
  if (error) throw toServiceError(error)
  return data
}

export async function returnRequest(input: ReturnRequestInput): Promise<void> {
  const { error } = await getSupabase().rpc('return_purchase_request', {
    p_id: input.id, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

export async function adviseRequest(input: AdviseRequestInput): Promise<void> {
  const { error } = await getSupabase().rpc('advise_purchase_request', {
    p_id: input.id, p_opinion: input.opinion, p_reason: input.reason, p_expected_round: input.expectedRound,
  })
  if (error) throw toServiceError(error)
}

/** Achats médicaux qui attendent l'avis du médecin-chef, ou dont l'avis a été donné depuis `since`. */
export async function listMedicalAdvice(input: { facilityId: string; pending: boolean; since: string }): Promise<MedicalAdvice[]> {
  const { data, error } = await getSupabase().rpc('purchase_medical_advice', {
    p_facility_id: input.facilityId, p_pending: input.pending, p_since: input.pending ? undefined : input.since,
  })
  if (error) throw toServiceError(error)
  return data as unknown as MedicalAdvice[]
}

export async function decideRequest(input: DecideRequestInput): Promise<RequestRow> {
  const { data, error } = await getSupabase().rpc('decide_purchase_request', {
    p_id: input.id, p_decision: input.decision, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function listServices(facilityId: string): Promise<ServiceOption[]> {
  const { data, error } = await getSupabase().from('services').select('id, name')
    .eq('facility_id', facilityId).eq('is_active', true).order('name')
  if (error) throw toServiceError(error)
  return data
}

/** Produits de la pharmacie qu'on peut acheter. */
export async function listHealthProducts(): Promise<HealthProduct[]> {
  const { data, error } = await getSupabase().from('pharmacy_products')
    .select('id, name, code, dispensing_unit, purchase_unit, units_per_purchase_unit').eq('status', 'ACTIVE').order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function listPurchaseNeeds(facilityId: string): Promise<PurchaseNeed[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_purchase_needs', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function listStoreNeeds(facilityId: string): Promise<StoreNeed[]> {
  const { data, error } = await getSupabase().rpc('store_purchase_needs', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function listLastPrices(requestId: string): Promise<LastPrice[]> {
  const { data, error } = await getSupabase().rpc('purchase_last_prices', { p_request_id: requestId })
  if (error) throw toServiceError(error)
  return data
}

export async function getSettings(): Promise<PurchasingSettings> {
  const { data, error } = await getSupabase().from('purchasing_settings')
    .select('high_value_threshold, order_tolerance_percent, quotes_required').maybeSingle()
  if (error) throw toServiceError(error)
  // Rien d'enregistré : les valeurs que la base applique d'elle-même.
  return {
    highValueThreshold: data?.high_value_threshold ?? 500_000,
    orderTolerancePercent: data?.order_tolerance_percent ?? 10,
    quotesRequired: data?.quotes_required ?? 3,
  }
}

export async function saveSettings(input: PurchasingSettings): Promise<void> {
  const { error } = await getSupabase().rpc('set_purchasing_settings', {
    p_high_value_threshold: input.highValueThreshold,
    p_order_tolerance_percent: input.orderTolerancePercent,
    p_quotes_required: input.quotesRequired,
  })
  if (error) throw toServiceError(error)
}

/** Tous les fournisseurs : ceux des achats et ceux de la pharmacie. */
export async function listSuppliers(): Promise<SupplierRow[]> {
  const { data, error } = await getSupabase().from('pharmacy_suppliers').select('*').order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function saveSupplier(input: GeneralSupplierInput): Promise<SupplierRow> {
  const { data, error } = await getSupabase().rpc('save_general_supplier', {
    p_id: input.id as string,
    p_name: input.name,
    p_supplier_type: input.supplierType,
    p_suspended: input.suspended,
    p_status_reason: opt(input.statusReason),
    p_tax_id: opt(input.taxId),
    p_address: opt(input.address),
    p_phone: opt(input.phone),
    p_email: opt(input.email),
    p_contact_name: opt(input.contactName),
    p_contact_phone: opt(input.contactPhone),
    p_payment_days: parseWhole(input.paymentDays) ?? undefined,
    p_notes: opt(input.notes),
    p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
  return data
}

/** Délai de paiement, seule information que les achats tiennent sur un fournisseur de la pharmacie. */
export async function setPaymentDays(input: { supplierId: string; paymentDays: string; expectedUpdatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('set_supplier_payment_days', {
    p_supplier_id: input.supplierId,
    p_payment_days: parseWhole(input.paymentDays) as number,
    p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
}

