import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  Approval, ApprovalRow, Capacity, CreateOrderInput, Delivery, DeliveryState, OrderDetail, OrderItem, OrderItemRow, OrderReceipt, OrderRow,
  OrderView, PurchaseKind, PurchaseOrder, Quote, QuoteInput, QuoteRow, ReceiveOrderInput, RecentReceipt, RequestBudget, SupplierRow,
} from '../types'

/** Nombre de commandes lues au plus dans une liste (même limite que purchase_open_orders). */
export const ORDERS_LIMIT = 200

const UUID = /^[0-9a-f-]{36}$/i
const NOT_FOUND = 'Cette commande est introuvable, ou vous n’y avez pas accès.'

/** Texte vide → absent. */
function opt(value: string): string | undefined {
  const t = value.trim()
  return t === '' ? undefined : t
}

// ------------------------------------------------------------------ devis

/** Tous les devis d'une demande, remplacés et retirés compris, le moins cher d'abord. */
export async function listQuotes(requestId: string): Promise<Quote[]> {
  const { data, error } = await getSupabase().from('purchase_quotes')
    .select('*, recorder:profiles!purchase_quotes_recorded_by_fkey(display_name)')
    .eq('purchase_request_id', requestId).order('total_amount').order('created_at')
  if (error) throw toServiceError(error)
  return (data as unknown as (QuoteRow & { recorder: { display_name: string } | null })[])
    .map(({ recorder, ...q }) => ({ ...q, recorded_by_name: recorder?.display_name ?? null }))
}

export async function recordQuote(input: QuoteInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_purchase_quote', {
    p_purchase_request_id: input.requestId,
    p_supplier_id: input.supplierId,
    p_total_amount: input.totalAmount,
    p_quoted_on: input.quotedOn,
    p_quote_reference: opt(input.reference),
    p_valid_until: input.validUntil ?? undefined,
    p_delivery_days: input.deliveryDays ?? undefined,
    p_notes: opt(input.notes),
  })
  if (error) throw toServiceError(error)
}

export async function withdrawQuote(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('withdraw_purchase_quote', { p_quote_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

// -------------------------------------------------------------- commandes

const ORDER_SELECT = '*, '
  + 'orderer:profiles!purchase_orders_ordered_by_fkey(display_name), '
  + 'requester:profiles!purchase_orders_requested_by_fkey(display_name), '
  + 'ender:profiles!purchase_orders_ended_by_fkey(display_name), '
  + 'reopener:profiles!purchase_orders_reopened_by_fkey(display_name), '
  + 'request:purchase_requests!purchase_orders_request(request_number, reason, estimated_total, approval_threshold)'

type Named = { display_name: string } | null
type OrderJoin = OrderRow & {
  orderer: Named
  requester: Named
  ender: Named
  reopener: Named
  request: { request_number: string; reason: string; estimated_total: number; approval_threshold: number } | null
}

/** Complète les commandes par ce que seule la base sait dire (accords attendus, livraison). */
async function toOrders(rows: OrderJoin[]): Promise<PurchaseOrder[]> {
  if (rows.length === 0) return []
  const { data, error } = await getSupabase().rpc('purchase_order_follow_up', { p_order_ids: rows.map((o) => o.id) })
  if (error) throw toServiceError(error)
  const follow = new Map(data.map((f) => [f.order_id, f]))
  return rows.map(({ orderer, requester, ender, reopener, request, ...o }) => {
    const f = follow.get(o.id)
    return {
      ...o,
      ordered_by_name: orderer?.display_name ?? null,
      requested_by_name: requester?.display_name ?? null,
      ended_by_name: ender?.display_name ?? null,
      reopened_by_name: reopener?.display_name ?? null,
      request_number: request?.request_number ?? '—',
      request_reason: request?.reason ?? '',
      request_total: request?.estimated_total ?? 0,
      approval_threshold: request?.approval_threshold ?? 0,
      missing: (f?.missing ?? []) as Capacity[],
      can_decide: f?.can_decide ?? false,
      delivery: (f?.delivery ?? 'NONE') as DeliveryState,
      correctable: f?.correctable ?? false,
    }
  })
}

/** Commandes encore à valider, à livrer ou à ressaisir, les plus attendues d'abord. */
export async function listOpenOrders(facilityId: string, kind?: PurchaseKind): Promise<PurchaseOrder[]> {
  const db = getSupabase()
  const open = await db.rpc('purchase_open_orders', { p_facility_id: facilityId, p_kind: kind })
  if (open.error) throw toServiceError(open.error)
  if (open.data.length === 0) return []
  const rank = new Map(open.data.map((id, i) => [id, i]))
  const { data, error } = await db.from('purchase_orders').select(ORDER_SELECT).in('id', open.data)
  if (error) throw toServiceError(error)
  const orders = await toOrders(data as unknown as OrderJoin[])
  return orders.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
}

/** Commandes de l'établissement (la base ne rend que celles que la personne peut lire). */
export async function listOrders(input: { facilityId: string; view: OrderView; since: string }): Promise<PurchaseOrder[]> {
  if (input.view === 'OPEN') return listOpenOrders(input.facilityId)
  let query = getSupabase().from('purchase_orders').select(ORDER_SELECT).eq('facility_id', input.facilityId)
  query = input.view === 'TO_DECIDE'
    ? query.eq('status', 'TO_APPROVE').order('ordered_at')
    : query.gte('order_date', input.since).order('ordered_at', { ascending: false })
  const { data, error } = await query.limit(ORDERS_LIMIT)
  if (error) throw toServiceError(error)
  return toOrders(data as unknown as OrderJoin[])
}

export async function listRequestOrders(requestId: string): Promise<PurchaseOrder[]> {
  const { data, error } = await getSupabase().from('purchase_orders').select(ORDER_SELECT)
    .eq('purchase_request_id', requestId).order('ordered_at')
  if (error) throw toServiceError(error)
  return toOrders(data as unknown as OrderJoin[])
}

type ReceiptJoin = Omit<OrderReceipt, 'number' | 'received_by_name'> & { receipt_number: string; receiver: Named }

function toReceipt({ receipt_number, receiver, ...r }: ReceiptJoin): OrderReceipt {
  return { ...r, number: receipt_number, received_by_name: receiver?.display_name ?? null }
}

const RECEIPT_FIELDS = 'id, receipt_number, received_on, created_at, cancelled_at, cancel_reason'

/** Commande complète : articles et ce qui en est reçu, validations, réceptions, coordonnées pour l'imprimer. */
export async function getOrder(id: string): Promise<OrderDetail> {
  if (!UUID.test(id)) throw new ServiceError(NOT_FOUND, 'P0002')
  const db = getSupabase()
  const found = await db.from('purchase_orders').select(ORDER_SELECT).eq('id', id).maybeSingle()
  if (found.error) throw toServiceError(found.error)
  if (!found.data) throw new ServiceError(NOT_FOUND, 'P0002')
  const row = found.data as unknown as OrderJoin
  const [orders, items, progress, approvals, general, pharmacy, supplier, facility] = await Promise.all([
    toOrders([row]),
    db.from('purchase_order_items').select('*, asked:purchase_request_items!purchase_order_items_request_item(estimated_unit_price)')
      .eq('purchase_order_id', id).order('line_number'),
    db.rpc('purchase_order_progress', { p_order_id: id }),
    db.from('purchase_approvals').select('*, decider:profiles!purchase_approvals_decided_by_fkey(display_name)')
      .eq('purchase_order_id', id).order('decided_at'),
    db.from('purchase_receipts').select(`${RECEIPT_FIELDS}, receiver:profiles!purchase_receipts_received_by_fkey(display_name)`)
      .eq('purchase_order_id', id).order('created_at'),
    db.from('purchase_order_pharmacy_receipts')
      .select(`receipt:pharmacy_receipts!purchase_order_pharmacy_receipts_receipt(${RECEIPT_FIELDS}, receiver:profiles!pharmacy_receipts_received_by_fkey(display_name))`)
      .eq('purchase_order_id', id).order('created_at'),
    db.from('pharmacy_suppliers').select('*').eq('id', row.supplier_id).maybeSingle(),
    db.from('facilities').select('name, address, phone, email').eq('id', row.facility_id).maybeSingle(),
  ])
  const failed = items.error ?? progress.error ?? approvals.error ?? general.error ?? pharmacy.error ?? supplier.error ?? facility.error
  if (failed) throw toServiceError(failed)
  return {
    order: orders[0],
    items: (items.data as unknown as (OrderItemRow & { asked: { estimated_unit_price: number } | null })[]).map(({ asked, ...i }): OrderItem => {
      const p = progress.data?.find((x) => x.order_item_id === i.id)
      return {
        ...i, estimated_unit_price: asked?.estimated_unit_price ?? 0,
        units_received: p?.units_received ?? 0, units_left: p?.units_left ?? i.quantity * i.units_per_unit,
      }
    }),
    approvals: (approvals.data as unknown as (ApprovalRow & { decider: Named })[])
      .map(({ decider, ...a }): Approval => ({ ...a, decided_by_name: decider?.display_name ?? null })),
    receipts: [
      ...(general.data as unknown as ReceiptJoin[]).map(toReceipt),
      // Réception de la pharmacie illisible pour cette personne : elle n'est pas rendue.
      ...(pharmacy.data as unknown as { receipt: ReceiptJoin | null }[]).flatMap((l) => (l.receipt ? [toReceipt(l.receipt)] : [])),
    ],
    supplier: supplier.data as SupplierRow | null,
    facility: facility.data,
  }
}

export async function getBudget(requestId: string): Promise<RequestBudget> {
  const { data, error } = await getSupabase().rpc('purchase_request_budget', { p_request_id: requestId })
  if (error) throw toServiceError(error)
  return { committed: data[0]?.committed_amount ?? 0, authorized: data[0]?.authorized_amount ?? 0 }
}

export async function createOrder(input: CreateOrderInput): Promise<OrderRow> {
  const { data, error } = await getSupabase().rpc('create_purchase_order', {
    p_purchase_request_id: input.requestId,
    p_supplier_id: input.supplierId,
    p_lines: input.lines.map((l) => ({ request_item_id: l.requestItemId, quantity: l.quantity, unit_price: l.unitPrice, tax_rate: l.taxRate })),
    p_expected_total: input.expectedTotal,
    p_expected_on: input.expectedOn ?? undefined,
    p_selection_reason: opt(input.selectionReason),
    p_notes: opt(input.notes),
    p_submission_id: input.submissionId,
    p_delivery_fee: input.deliveryFee,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function decideOrder(input: { id: string; decision: 'APPROVED' | 'REFUSED'; reason: string; expectedUpdatedAt: string }): Promise<OrderRow> {
  const { data, error } = await getSupabase().rpc('decide_purchase_order', {
    p_id: input.id, p_decision: input.decision, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function endOrder(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('end_purchase_order', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function reopenOrder(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('reopen_purchase_order', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------- livraisons

/** Regroupe des lignes consécutives qui portent le même identifiant. */
function groupBy<R, G>(rows: R[], key: (row: R) => string, start: (row: R) => G, add: (group: G, row: R) => void): G[] {
  const groups = new Map<string, G>()
  for (const row of rows) {
    let group = groups.get(key(row))
    if (!group) {
      group = start(row)
      groups.set(key(row), group)
    }
    add(group, row)
  }
  return [...groups.values()]
}

/** Livraisons hors pharmacie attendues, sans les prix. */
export async function listDeliveries(facilityId: string): Promise<Delivery[]> {
  const { data, error } = await getSupabase().rpc('purchase_deliveries', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return groupBy(data, (r) => r.order_id, (r): Delivery => ({
    order_id: r.order_id, order_number: r.order_number, supplier_name: r.supplier_name, order_date: r.order_date,
    expected_on: r.expected_on, requester_name: r.requester_name, can_receive: r.can_receive, lines: [],
  }), (d, r) => d.lines.push({
    order_item_id: r.order_item_id, description: r.description, unit_label: r.unit_label,
    quantity_ordered: r.quantity_ordered, quantity_received: r.quantity_received, quantity_left: r.quantity_left,
  }))
}

/** Livraisons hors pharmacie déjà notées, les plus récentes d'abord. */
export async function listRecentReceipts(facilityId: string, since: string): Promise<RecentReceipt[]> {
  const { data, error } = await getSupabase().rpc('purchase_recent_receipts', { p_facility_id: facilityId, p_since: since })
  if (error) throw toServiceError(error)
  return groupBy(data, (r) => r.receipt_id, (r): RecentReceipt => ({
    receipt_id: r.receipt_id, receipt_number: r.receipt_number, order_id: r.order_id, order_number: r.order_number,
    supplier_name: r.supplier_name, received_on: r.received_on, delivery_note_number: r.delivery_note_number, notes: r.notes,
    received_by_name: r.received_by_name, created_at: r.created_at, cancelled_at: r.cancelled_at, cancel_reason: r.cancel_reason,
    can_cancel: r.can_cancel, lines: [],
  }), (g, r) => g.lines.push({
    description: r.description, unit_label: r.unit_label, quantity_received: r.quantity_received,
    quantity_rejected: r.quantity_rejected, reject_reason: r.reject_reason,
  }))
}

export async function receiveOrder(input: ReceiveOrderInput): Promise<void> {
  const { error } = await getSupabase().rpc('receive_purchase_order', {
    p_order_id: input.orderId,
    p_lines: input.lines.map((l) => ({
      order_item_id: l.orderItemId, quantity_received: l.received, quantity_rejected: l.rejected, reject_reason: opt(l.rejectReason) ?? null,
    })),
    p_received_on: input.receivedOn,
    p_delivery_note_number: opt(input.deliveryNoteNumber),
    p_notes: opt(input.notes),
    p_submission_id: input.submissionId,
  })
  if (error) throw toServiceError(error)
}

export async function cancelReceipt(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_purchase_receipt', { p_receipt_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}
