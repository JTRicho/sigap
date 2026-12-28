import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  AvailabilityRow, Destination, ExitType, Handover, ItemDetail, ItemInput, LevelsInput, Receipt, ReceiptDetail, ReceiptInput, Receiver,
  RequestDetail, ServeInput, StockRow, StoreHandoverRow, StoreItemRow, StoreLotRow, StoreMovementRow, StoreReceiptRow, StoreRequest,
  StoreRequestRow, StoreSupplier, SubmitInput, TransferLineInput,
} from '../types'

/** Nombre de lignes lues au plus dans une liste. */
export const LIST_LIMIT = 200
const MOVEMENTS_LIMIT = 100
const OPEN = ['SUBMITTED', 'PARTIALLY_SERVED']

function toError(error: Parameters<typeof toServiceError>[0]): ServiceError {
  // 23505 : « Un article porte déjà ce nom », rédigé par la base.
  return error.code === '23505' ? new ServiceError(error.message, error.code) : toServiceError(error)
}

/** Texte vide → absent. */
function opt(value: string): string | undefined {
  return value.trim() || undefined
}

function checkId(id: string, message: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ServiceError(message, 'P0002')
}

type Name = { display_name: string } | null

// ---------------------------------------------------------------- stock, articles
export async function getStock(facilityId: string): Promise<StockRow[]> {
  const { data, error } = await getSupabase().rpc('store_stock', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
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
      .select('*, performer:profiles!store_movements_performed_by_fkey(display_name), lot:store_lots!store_movements_lot(batch_number)')
      .eq('item_id', id).eq('facility_id', facilityId).order('performed_at', { ascending: false }).limit(MOVEMENTS_LIMIT),
  ])
  const failed = item.error ?? lots.error ?? movements.error
  if (failed) throw toServiceError(failed)
  if (!item.data) throw new ServiceError(ITEM_NOT_FOUND, 'P0002')
  type LotJoin = StoreLotRow & { receipt: { receipt_number: string; received_on: string } | null }
  type MovementJoin = StoreMovementRow & { performer: Name; lot: { batch_number: string | null } | null }
  return {
    item: item.data,
    lots: (lots.data as unknown as LotJoin[]).map(({ receipt, ...l }) => ({
      ...l, receipt_number: receipt?.receipt_number ?? null, received_on: receipt?.received_on ?? null,
    })),
    movements: (movements.data as unknown as MovementJoin[]).map(({ performer, lot, ...m }) => ({
      ...m, performed_by_name: performer?.display_name ?? null, batch_number: lot?.batch_number ?? null,
    })),
  }
}

export async function saveItem(input: ItemInput): Promise<StoreItemRow> {
  const { data, error } = await getSupabase().rpc('save_store_item', {
    p_id: input.id as string,
    p_name: input.name,
    p_category: input.category,
    p_unit_label: input.unitLabel,
    p_critical_level: input.criticalLevel,
    p_maximum_level: input.maximumLevel ?? undefined,
    p_purchase_unit: opt(input.purchaseUnit),
    p_units_per_purchase_unit: input.unitsPerPurchaseUnit,
    p_storage_location: opt(input.storageLocation),
    p_notes: opt(input.notes),
    p_status: input.withdrawn ? 'WITHDRAWN' : 'ACTIVE',
    p_status_reason: input.withdrawn ? opt(input.statusReason) : undefined,
    p_expected_updated_at: input.expectedUpdatedAt ?? undefined,
  })
  if (error) throw toError(error)
  return data
}

export async function setLevels(input: LevelsInput): Promise<StoreItemRow> {
  const { data, error } = await getSupabase().rpc('set_store_item_levels', {
    p_id: input.id, p_critical_level: input.criticalLevel, p_maximum_level: input.maximumLevel as number,
    p_storage_location: input.storageLocation, p_expected_updated_at: input.expectedUpdatedAt,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function setLotBlocked(input: { lotId: string; blocked: boolean; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('set_store_lot_blocked', { p_lot_id: input.lotId, p_blocked: input.blocked, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function recordExit(input: { lotId: string; type: ExitType; quantity: number; reason: string; requestId: string }): Promise<void> {
  const { error } = await getSupabase().rpc('record_store_exit', {
    p_lot_id: input.lotId, p_movement_type: input.type, p_quantity: input.quantity, p_reason: opt(input.reason), p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
}

// ---------------------------------------------------------------- entrées
const RECEIPT_SELECT = '*, supplier:pharmacy_suppliers!store_receipts_supplier_same_org(name), '
  + 'receiver:profiles!store_receipts_received_by_fkey(display_name), '
  + 'canceller:profiles!store_receipts_cancelled_by_fkey(display_name), '
  + 'lots:store_lots!store_lots_receipt(id)'

type ReceiptJoin = StoreReceiptRow & { supplier: { name: string } | null; receiver: Name; canceller: Name; lots: { id: string }[] }

function toReceipt({ supplier, receiver, canceller, lots, ...r }: ReceiptJoin): Receipt {
  return {
    ...r, supplier_name: supplier?.name ?? null, received_by_name: receiver?.display_name ?? null,
    cancelled_by_name: canceller?.display_name ?? null, line_count: lots.length,
  }
}

export async function listReceipts(facilityId: string, since: string): Promise<Receipt[]> {
  const { data, error } = await getSupabase().from('store_receipts').select(RECEIPT_SELECT)
    .eq('facility_id', facilityId).gte('received_on', since)
    .order('received_on', { ascending: false }).order('created_at', { ascending: false }).limit(LIST_LIMIT)
  if (error) throw toServiceError(error)
  return (data as unknown as ReceiptJoin[]).map(toReceipt)
}

const RECEIPT_NOT_FOUND = 'Cette entrée est introuvable, ou vous n’y avez pas accès.'

export async function getReceipt(id: string): Promise<ReceiptDetail> {
  checkId(id, RECEIPT_NOT_FOUND)
  const db = getSupabase()
  const [receipt, lines] = await Promise.all([
    db.from('store_receipts').select(RECEIPT_SELECT).eq('id', id).maybeSingle(),
    db.from('store_lots').select('*, item:store_items!store_lots_item_same_org(name, unit_label)').eq('receipt_id', id).order('line_no'),
  ])
  const failed = receipt.error ?? lines.error
  if (failed) throw toServiceError(failed)
  if (!receipt.data) throw new ServiceError(RECEIPT_NOT_FOUND, 'P0002')
  return {
    receipt: toReceipt(receipt.data as unknown as ReceiptJoin),
    lines: (lines.data as unknown as (StoreLotRow & { item: { name: string; unit_label: string } })[])
      .map(({ item, ...l }) => ({ ...l, item_name: item.name, unit_label: item.unit_label })),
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
      item_id: l.itemId, batch_number: l.batchNumber, expiry_date: l.expiryDate,
      [l.inPacks ? 'packs' : 'quantity']: l.quantity,
      ...(l.cost == null ? {} : { [l.inPacks ? 'pack_cost' : 'unit_cost']: l.cost }),
    })),
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelReceipt(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_store_receipt', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

export async function listSuppliers(): Promise<StoreSupplier[]> {
  const { data, error } = await getSupabase().from('pharmacy_suppliers')
    .select('id, name, status, supplies_health_products, authorization_expires_on').neq('status', 'SUSPENDED').order('name')
  if (error) throw toServiceError(error)
  return data
}

// ---------------------------------------------------------------- demandes, remises
const REQUEST_SELECT = '*, service:services!store_requests_service_id_fkey(name), '
  + 'requester:profiles!store_requests_requested_by_fkey(display_name), '
  + 'ender:profiles!store_requests_ended_by_fkey(display_name), '
  + 'items:store_request_items!store_request_items_store_request_id_fkey(id)'

type RequestJoin = StoreRequestRow & { service: { name: string } | null; requester: Name; ender: Name; items: { id: string }[] }

function toRequest({ service, requester, ender, items, ...r }: RequestJoin): StoreRequest {
  return {
    ...r, service_name: service?.name ?? null, requested_by_name: requester?.display_name ?? null,
    ended_by_name: ender?.display_name ?? null, item_count: items.length,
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
    .eq('facility_id', facilityId).eq('is_active', true).order('name')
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
      quantity: l.quantity, note: opt(l.note) ?? null,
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
    p_lines: input.lines.map((l) => ({ movement_id: l.movementId, accepted: l.accepted, reason: opt(l.reason) ?? null, quarantine: l.quarantine })),
  })
  if (error) throw toServiceError(error)
}
