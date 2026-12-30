import { readAll } from '@/core/data/readAll'
import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  AvailabilityRow, Counted, Destination, ExitType, Handover, ItemDetail, ItemInput, JournalFilter, JournalRow, PharmacyNeed, Receipt, ReceiptDetail, ReceiptInput, ReceivedHandover, ReceiveDeliveryInput, NotedDelivery, Receiver,
  RequestDetail, ReturnableRow, ReturnInput, ServeInput, StockRow, StoreDelivery, StoreHandoverRow, StoreItemRow, StoreLotRow, StoreMovementRow, StoreReceiptRow, StoreRequest,
  StoreRequestRow, StoreSupplier, SubmitInput, TransferLineInput,
} from '../types'

/** Nombre de lignes lues au plus dans une liste. */
export const LIST_LIMIT = 200
const MOVEMENTS_LIMIT = 100
/** Mouvements du journal lus à la fois. */
export const JOURNAL_PAGE = 50
const OPEN = ['SUBMITTED', 'PARTIALLY_SERVED']

function toError(error: Parameters<typeof toServiceError>[0]): ServiceError {
  // 23505 : « Un article porte déjà ce nom », rédigé par la base.
  return error.code === '23505' ? new ServiceError(error.message, error.code) : toServiceError(error)
}

/** Texte vide → absent. */
function opt(value: string): string | undefined {
  return value.trim() || undefined
}

/** Unité comptée, avec le contenu affiché : la base refuse s'il a changé entre-temps. */
function countedIn(counted: Counted | null) {
  return counted ? { unit: counted.unit, units_per_unit: counted.units } : {}
}

function checkId(id: string, message: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ServiceError(message, 'P0002')
}

type Name = { display_name: string } | null

// ---------------------------------------------------------------- stock, articles
export async function getStock(facilityId: string): Promise<StockRow[]> {
  const { data, error } = await getSupabase().rpc('store_stock', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as StockRow[]
}

const ITEM_NOT_FOUND = 'Cet article est introuvable, ou vous n’y avez pas accès.'

export async function getItem(id: string, facilityId: string): Promise<ItemDetail> {
  checkId(id, ITEM_NOT_FOUND)
  const db = getSupabase()
  const [item, lots, movements] = await Promise.all([
    db.from('store_items').select('*').eq('id', id).maybeSingle(),
    db.from('store_lots').select('*, receipt:store_receipts!store_lots_receipt(receipt_number, received_on)')
      .eq('item_id', id).eq('facility_id', facilityId).gt('quantity_available', 0)
      .order('expiry_date', { nullsFirst: false }).order('created_at').limit(LIST_LIMIT),
    db.from('store_movements')
      .select('*, performer:profiles!store_movements_performed_by_fkey(display_name), lot:store_lots!store_movements_lot(batch_number), location:store_locations!store_movements_location(full_code)')
      // Un déplacement est écrit en deux mouvements : une seule ligne suffit.
      .eq('item_id', id).eq('facility_id', facilityId).neq('movement_type', 'MOVE_OUT').order('performed_at', { ascending: false }).limit(MOVEMENTS_LIMIT),
  ])
  const failed = item.error ?? lots.error ?? movements.error
  if (failed) throw toServiceError(failed)
  if (!item.data) throw new ServiceError(ITEM_NOT_FOUND, 'P0002')
  type LotJoin = StoreLotRow & { receipt: { receipt_number: string; received_on: string } | null }
  type MovementJoin = StoreMovementRow & { performer: Name; lot: { batch_number: string | null } | null; location: { full_code: string } | null }
  // D'où viennent les articles déplacés.
  const sourceIds = movements.data?.flatMap((m) => m.moved_from_id ?? []) ?? []
  const sources = sourceIds.length === 0 ? null
    : await db.from('store_movements').select('id, location:store_locations!store_movements_location(full_code)').in('id', sourceIds)
  if (sources?.error) throw toServiceError(sources.error)
  const fromCode = new Map((sources?.data as unknown as { id: string; location: { full_code: string } | null }[] | undefined)?.map((s) => [s.id, s.location?.full_code ?? null]))
  const corrected = new Set(movements.data?.map((m) => m.corrected_movement_id))
  return {
    item: item.data,
    lots: (lots.data as unknown as LotJoin[]).map(({ receipt, ...l }) => ({
      ...l, receipt_number: receipt?.receipt_number ?? null, received_on: receipt?.received_on ?? null,
    })),
    movements: (movements.data as unknown as MovementJoin[]).map(({ performer, lot, location, ...m }) => ({
      ...m, performed_by_name: performer?.display_name ?? null, batch_number: lot?.batch_number ?? null, location_code: location?.full_code ?? null, from_code: fromCode.get(m.moved_from_id ?? '') ?? null, corrected: corrected.has(m.id),
    })),
  }
}

export async function saveItem(input: ItemInput): Promise<StoreItemRow> {
  const { data, error } = await getSupabase().rpc('save_store_item', {
    p_id: input.id as string,
    p_name: input.name,
    p_category_id: input.categoryId,
    p_unit_label: input.unitLabel,
    p_critical_level: input.criticalLevel ?? undefined,
    p_maximum_level: input.maximumLevel ?? undefined,
    p_purchase_unit: opt(input.purchaseUnit),
    p_units_per_purchase_unit: input.unitsPerPurchaseUnit,
    p_notes: opt(input.notes),
    p_status: input.withdrawn ? 'WITHDRAWN' : 'ACTIVE',
    p_status_reason: input.withdrawn ? opt(input.statusReason) : undefined,
    p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
    p_facility_id: input.facilityId,
  })
  if (error) throw toError(error)
  return data
}

export async function recordExit(input: { lotId: string; type: ExitType; quantity: number; reasonId: string | null; reason: string; requestId: string; locationId: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('record_store_exit', {
    p_lot_id: input.lotId, p_movement_type: input.type, p_quantity: input.quantity, p_reason: opt(input.reason), p_request_id: input.requestId,
    p_location_id: input.locationId ?? undefined, p_reason_id: input.reasonId ?? undefined,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- journal, retours des services
export async function listMovements(filter: JournalFilter, offset: number): Promise<JournalRow[]> {
  const { data, error } = await getSupabase().rpc('store_movement_list', {
    p_facility_id: filter.facilityId, p_types: filter.types.length ? filter.types : undefined, p_reason_id: opt(filter.reasonId), p_search: opt(filter.search),
    p_from: opt(filter.from), p_to: opt(filter.to), p_offset: offset, p_limit: JOURNAL_PAGE, p_item_id: opt(filter.itemId),
  })
  if (error) throw toServiceError(error)
  return data
}

/** Articles que les services ont reçus depuis un an et n'ont pas rendus. */
export async function listReturnable(facilityId: string): Promise<ReturnableRow[]> {
  return await readAll((from, to) => getSupabase().rpc('store_returnable', { p_facility_id: facilityId }).range(from, to)) as unknown as ReturnableRow[]
}

export async function recordReturn(input: ReturnInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_store_return', {
    p_movement_id: input.movementId, p_quantity: input.quantity, p_returned_by: input.returnedBy, p_reason_id: input.reasonId ?? undefined,
    p_note: opt(input.note), p_location_id: input.locationId ?? undefined, p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
}

export async function cancelReturn(input: { movementId: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_store_return', { p_movement_id: input.movementId, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- entrées
const RECEIPT_SELECT = '*, receiver:profiles!store_receipts_received_by_fkey(display_name), '
  + 'canceller:profiles!store_receipts_cancelled_by_fkey(display_name), '
  + 'order:purchase_orders!store_receipts_order(order_number), '
  + 'lots:store_lots!store_lots_receipt(id)'

type ReceiptJoin = StoreReceiptRow & { receiver: Name; canceller: Name; order: { order_number: string } | null; lots: { id: string }[] }

function toReceipt({ receiver, canceller, order, lots, ...r }: ReceiptJoin, suppliers: StoreSupplier[]): Receipt {
  return {
    ...r, supplier_name: suppliers.find((s) => s.id === r.supplier_id)?.name ?? null, received_by_name: receiver?.display_name ?? null,
    cancelled_by_name: canceller?.display_name ?? null, order_number: order?.order_number ?? null, line_count: lots.length,
  }
}

export async function listReceipts(facilityId: string, since: string): Promise<Receipt[]> {
  const [receipts, suppliers] = await Promise.all([
    getSupabase().from('store_receipts').select(RECEIPT_SELECT)
      .eq('facility_id', facilityId).gte('received_on', since)
      .order('received_on', { ascending: false }).order('created_at', { ascending: false }).limit(LIST_LIMIT),
    listSuppliers(facilityId),
  ])
  if (receipts.error) throw toServiceError(receipts.error)
  return (receipts.data as unknown as ReceiptJoin[]).map((r) => toReceipt(r, suppliers))
}

const RECEIPT_NOT_FOUND = 'Cette entrée est introuvable, ou vous n’y avez pas accès.'

export async function getReceipt(id: string): Promise<ReceiptDetail> {
  checkId(id, RECEIPT_NOT_FOUND)
  const db = getSupabase()
  const [receipt, lines] = await Promise.all([
    db.from('store_receipts').select(RECEIPT_SELECT).eq('id', id).maybeSingle(),
    db.from('store_lots').select('*, item:store_items!store_lots_item_same_org(name, unit_label), movements:store_movements!store_movements_lot(movement_type, location:store_locations!store_movements_location(full_code))').eq('receipt_id', id).order('line_no'),
  ])
  const failed = receipt.error ?? lines.error
  if (failed) throw toServiceError(failed)
  if (!receipt.data) throw new ServiceError(RECEIPT_NOT_FOUND, 'P0002')
  const row = receipt.data as unknown as ReceiptJoin
  return {
    receipt: toReceipt(row, await listSuppliers(row.facility_id)),
    lines: (lines.data as unknown as (StoreLotRow & { item: { name: string; unit_label: string }; movements: { movement_type: string; location: { full_code: string } | null }[] })[])
      .map(({ item, movements, ...l }) => ({ ...l, item_name: item.name, unit_label: item.unit_label, entry_code: movements.find((m) => m.movement_type === 'RECEIPT')?.location?.full_code ?? null })),
  }
}

export async function recordReceipt(input: ReceiptInput): Promise<StoreReceiptRow> {
  const { data, error } = await getSupabase().rpc('record_store_receipt', {
    p_facility_id: input.facilityId,
    p_kind: input.kind,
    p_supplier_id: input.supplierId ?? undefined,
    p_invoice_number: opt(input.invoiceNumber),
    p_delivery_note_number: opt(input.deliveryNoteNumber),
    p_received_on: input.receivedOn,
    p_notes: opt(input.notes),
    p_request_id: input.requestId,
    p_lines: input.lines.map((l) => ({
      item_id: l.itemId, batch_number: l.batchNumber, expiry_date: l.expiryDate, location_id: l.locationId,
      quantity: l.quantity, ...countedIn(l.counted),
      ...(l.cost == null ? {} : { [l.counted ? 'pack_cost' : 'unit_cost']: l.cost }),
    })),
  })
  if (error) throw toServiceError(error)
  return data
}

/** Commandes signées que le magasin attend, sans leurs prix. */
export async function listDeliveries(facilityId: string): Promise<StoreDelivery[]> {
  const { data, error } = await getSupabase().rpc('store_deliveries', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  // Une ligne lue par article : on les regroupe par commande.
  const orders = new Map<string, StoreDelivery>()
  for (const r of data) {
    const order = orders.get(r.order_id) ?? {
      order_id: r.order_id, order_number: r.order_number, supplier_name: r.supplier_name, health: r.health, medical: r.medical, order_date: r.order_date,
      expected_on: r.expected_on, due_on: r.due_on, is_late: r.is_late, requester_name: r.requester_name, service_name: r.service_name, can_receive: r.can_receive, items: [],
    }
    order.items.push(r as StoreDelivery['items'][number])
    orders.set(r.order_id, order)
  }
  return [...orders.values()]
}

export async function receiveDelivery(input: ReceiveDeliveryInput): Promise<NotedDelivery> {
  const { data, error } = await getSupabase().rpc('receive_store_order', {
    p_order_id: input.orderId,
    p_lines: input.lines.map((l) => ({
      order_item_id: l.orderItemId, [l.inPacks ? 'packs' : 'quantity']: l.quantity, batch_number: l.batchNumber, expiry_date: l.expiryDate,
      quantity_rejected: l.rejected, reject_reason: opt(l.rejectReason) ?? null, location_id: l.locationId,
    })),
    p_invoice_number: opt(input.invoiceNumber),
    p_delivery_note_number: opt(input.deliveryNoteNumber),
    p_received_on: input.receivedOn,
    p_notes: opt(input.notes),
    p_submission_id: input.submissionId,
  })
  if (error) throw toServiceError(error)
  const r = data[0]
  return { entryId: r?.store_receipt_id ?? null, entryNumber: r?.store_receipt_number ?? null, otherNumber: r?.receipt_number ?? null }
}

/** Produits de la pharmacie sous leur stock minimum, et ce qu'elle peut demander au magasin. */
export async function listPharmacyNeeds(facilityId: string): Promise<PharmacyNeed[]> {
  const { data, error } = await getSupabase().rpc('pharmacy_store_needs', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelReceipt(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_store_receipt', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function listSuppliers(facilityId: string): Promise<StoreSupplier[]> {
  const { data, error } = await getSupabase().rpc('store_suppliers', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

// ---------------------------------------------------------------- demandes, remises
const REQUEST_SELECT = '*, service:services!store_requests_service_id_fkey(name), '
  + 'requester:profiles!store_requests_requested_by_fkey(display_name), '
  + 'ender:profiles!store_requests_ended_by_fkey(display_name), '
  + 'items:store_request_items!store_request_items_store_request_id_fkey(id), '
  + 'handovers:store_handovers!store_handovers_store_request(status)'

type RequestJoin = StoreRequestRow & { service: { name: string } | null; requester: Name; ender: Name; items: { id: string }[]; handovers: { status: string }[] }

function toRequest({ service, requester, ender, items, handovers, ...r }: RequestJoin): StoreRequest {
  return {
    ...r, service_name: service?.name ?? null, requested_by_name: requester?.display_name ?? null,
    ended_by_name: ender?.display_name ?? null, item_count: items.length, in_transit: handovers.some((h) => h.status === 'IN_TRANSIT'),
  }
}

/** `mine` : celles de la personne ; avec `pharmacy`, aussi les réassorts demandés par ses collègues de la pharmacie. */
export async function listRequests(input: {
  facilityId: string; open: boolean; since: string; mine: string | null; pharmacy: boolean
}): Promise<StoreRequest[]> {
  let query = getSupabase().from('store_requests').select(REQUEST_SELECT).eq('facility_id', input.facilityId)
  if (input.mine) query = input.pharmacy ? query.or(`requested_by.eq.${input.mine},destination.eq.PHARMACY`) : query.eq('requested_by', input.mine)
  query = input.open
    // URGENT avant NORMAL (ordre alphabétique inverse), puis les plus anciennes.
    ? query.in('status', OPEN).order('priority', { ascending: false }).order('requested_at')
    // Heure du Bénin.
    : query.not('status', 'in', `(${OPEN.join(',')})`).gte('updated_at', `${input.since}T00:00:00+01:00`).order('updated_at', { ascending: false })
  const { data, error } = await query.limit(LIST_LIMIT)
  if (error) throw toServiceError(error)
  return (data as unknown as RequestJoin[]).map(toRequest)
}

/** Demandes dont un envoi à la pharmacie attend son contrôle. */
export async function listTransfers(facilityId: string): Promise<(StoreHandoverRow & { request_number: string | null; handed_by_name: string | null })[]> {
  const { data, error } = await getSupabase().from('store_handovers')
    .select('*, request:store_requests!store_handovers_store_request(request_number), hander:profiles!store_handovers_handed_by_fkey(display_name)')
    .eq('facility_id', facilityId).eq('status', 'IN_TRANSIT').order('handed_at')
  if (error) throw toServiceError(error)
  return (data as unknown as (StoreHandoverRow & { request: { request_number: string } | null; hander: Name })[])
    .map(({ request, hander, ...h }) => ({ ...h, request_number: request?.request_number ?? null, handed_by_name: hander?.display_name ?? null }))
}

const REQUEST_NOT_FOUND = 'Cette demande est introuvable, ou vous n’y avez pas accès.'

export async function getRequest(id: string): Promise<RequestDetail> {
  checkId(id, REQUEST_NOT_FOUND)
  const db = getSupabase()
  const [request, items, handovers] = await Promise.all([
    db.from('store_requests').select(REQUEST_SELECT).eq('id', id).maybeSingle(),
    db.from('store_request_items').select('*').eq('store_request_id', id).order('line_no'),
    db.from('store_handovers')
      .select('*, hander:profiles!store_handovers_handed_by_fkey(display_name), receiver:profiles!store_handovers_received_by_fkey(display_name)')
      .eq('store_request_id', id).order('handed_at'),
  ])
  const failed = request.error ?? items.error ?? handovers.error
  if (failed) throw toServiceError(failed)
  if (!request.data) throw new ServiceError(REQUEST_NOT_FOUND, 'P0002')
  return {
    request: toRequest(request.data as unknown as RequestJoin),
    items: items.data ?? [],
    handovers: await Promise.all((handovers.data as unknown as (StoreHandoverRow & { hander: Name; receiver: Name })[])
      .map(async ({ hander, receiver, ...h }): Promise<Handover> => {
        const lines = await db.rpc('store_handover_lines', { p_handover_id: h.id })
        if (lines.error) throw toServiceError(lines.error)
        return { ...h, handed_by_name: hander?.display_name ?? null, received_by_name: receiver?.display_name ?? null, lines: lines.data }
      })),
  }
}

export async function getAvailability(facilityId: string, destination: Destination): Promise<AvailabilityRow[]> {
  const { data, error } = await getSupabase().rpc('store_availability', { p_facility_id: facilityId, p_destination: destination })
  if (error) throw toServiceError(error)
  return data
}

export async function listServices(facilityId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await getSupabase().from('services').select('id, name')
    .eq('facility_id', facilityId).eq('is_active', true).eq('store_destination', true).order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function submitRequest(input: SubmitInput): Promise<StoreRequestRow> {
  const { data, error } = await getSupabase().rpc('submit_store_request', {
    p_facility_id: input.facilityId,
    p_destination: input.destination,
    p_reason: input.reason,
    p_service_id: input.serviceId ?? undefined,
    p_priority: input.priority,
    p_request_id: input.requestId,
    p_lines: input.lines.map((l) => ({
      ...(l.itemId ? { item_id: l.itemId } : { description: l.description.trim(), unit_label: opt(l.unitLabel) ?? null }),
      quantity: l.quantity, ...countedIn(l.counted), note: opt(l.note) ?? null,
    })),
  })
  if (error) throw toServiceError(error)
  return data
}

export async function endRequest(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('end_store_request', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function listReceivers(facilityId: string): Promise<Receiver[]> {
  const { data, error } = await getSupabase().rpc('store_receivers', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function serveRequest(input: ServeInput): Promise<StoreHandoverRow> {
  const { data, error } = await getSupabase().rpc('serve_store_request', {
    p_id: input.id, p_received_by: input.receivedBy ?? undefined, p_request_id: input.requestId,
    p_items: input.items.map((i) => ({ request_item_id: i.requestItemId, quantity: i.quantity })),
  })
  if (error) throw toServiceError(error)
  return data
}

export async function receiveTransfer(input: { handoverId: string; lines: TransferLineInput[] }): Promise<void> {
  const { error } = await getSupabase().rpc('receive_store_transfer', {
    p_handover_id: input.handoverId,
    p_lines: input.lines.map((l) => ({ movement_id: l.movementId, accepted: l.accepted, outcome: l.outcome, reason: opt(l.reason) ?? null, quarantine: l.quarantine })),
  })
  if (error) throw toServiceError(error)
}

export async function cancelHandover(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_store_handover', { p_handover_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function linkRequestItem(input: { requestItemId: string; itemId: string; quantity: number }): Promise<void> {
  const { error } = await getSupabase().rpc('link_store_request_item', {
    p_request_item_id: input.requestItemId, p_item_id: input.itemId, p_quantity: input.quantity,
  })
  if (error) throw toServiceError(error)
}

export async function cancelExit(input: { movementId: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_store_exit', { p_movement_id: input.movementId, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function correctLot(input: { lotId: string; batchNumber: string; expiryDate: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('correct_store_lot', {
    p_lot_id: input.lotId, p_batch_number: input.batchNumber, p_expiry_date: input.expiryDate, p_reason: input.reason,
  })
  if (error) throw toServiceError(error)
}

/** Remises notées au nom de la personne, sur les 30 derniers jours : elle peut signaler une erreur. */
export async function listReceivedByMe(facilityId: string, userId: string, since: string): Promise<ReceivedHandover[]> {
  const db = getSupabase()
  const { data, error } = await db.from('store_handovers')
    // Un envoi que le pharmacien a contrôlé n'est pas une remise à son nom.
    .select('*, hander:profiles!store_handovers_handed_by_fkey(display_name), store_requests!inner(destination)')
    .eq('store_requests.destination', 'SERVICE').eq('facility_id', facilityId).eq('received_by', userId).eq('status', 'RECEIVED').gte('handed_at', `${since}T00:00:00+01:00`)
    .order('handed_at', { ascending: false }).limit(10)
  if (error) throw toServiceError(error)
  return Promise.all((data as unknown as (StoreHandoverRow & { hander: Name })[]).map(async ({ hander, ...h }) => {
    const lines = await db.rpc('store_handover_lines', { p_handover_id: h.id })
    if (lines.error) throw toServiceError(lines.error)
    return { ...h, handed_by_name: hander?.display_name ?? null, lines: lines.data }
  }))
}
