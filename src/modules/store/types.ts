import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
type Functions = Database['public']['Functions']

export type StoreItemRow = Tables['store_items']['Row']
export type StoreLotRow = Tables['store_lots']['Row']
export type StoreReceiptRow = Tables['store_receipts']['Row']
export type StoreRequestRow = Tables['store_requests']['Row']
export type StoreRequestItemRow = Tables['store_request_items']['Row']
export type StoreHandoverRow = Tables['store_handovers']['Row']
export type StoreMovementRow = Tables['store_movements']['Row']
export type StoreSupplier = Omit<Functions['store_suppliers']['Returns'][number], 'authorization_expires_on'> & { authorization_expires_on: string | null }

export type StockRow = Functions['store_stock']['Returns'][number]
export type AvailabilityRow = Functions['store_availability']['Returns'][number]
export type Receiver = Functions['store_receivers']['Returns'][number]
export type HandoverLine = Functions['store_handover_lines']['Returns'][number]

/** Pour qui sort l'article : un service (fournitures) ou la pharmacie (produits médicaux). */
export type Destination = 'SERVICE' | 'PHARMACY'
export type Priority = 'NORMAL' | 'URGENT'
export type ExitType = 'LOSS' | 'DAMAGE' | 'EXPIRY'
/** Ce que devient la part d'un envoi que la pharmacie n'accepte pas. */
export type Outcome = 'RETURNED' | 'DAMAGED' | 'MISSING'

export interface StoreRequest extends StoreRequestRow {
  service_name: string | null
  requested_by_name: string | null
  ended_by_name: string | null
  item_count: number
  /** Un envoi à la pharmacie attend son contrôle. */
  in_transit: boolean
}

export interface Handover extends StoreHandoverRow {
  handed_by_name: string | null
  received_by_name: string | null
  lines: HandoverLine[]
}

export type ReceivedHandover = Omit<Handover, 'received_by_name'>

export interface RequestDetail {
  request: StoreRequest
  items: StoreRequestItemRow[]
  handovers: Handover[]
}

export interface Receipt extends StoreReceiptRow {
  supplier_name: string | null
  received_by_name: string | null
  cancelled_by_name: string | null
  line_count: number
}

export interface ReceiptLine extends StoreLotRow {
  item_name: string
  unit_label: string
}

export interface ReceiptDetail {
  receipt: Receipt
  lines: ReceiptLine[]
}

export interface Lot extends StoreLotRow {
  receipt_number: string | null
  received_on: string | null
  /** Rappelé par la pharmacie : ne sort plus. */
  recalled: boolean
}

export interface Movement extends StoreMovementRow {
  performed_by_name: string | null
  batch_number: string | null
  /** Annulé par un autre mouvement. */
  corrected: boolean
}

export interface ItemDetail {
  item: StoreItemRow
  lots: Lot[]
  movements: Movement[]
}

export interface ItemInput {
  id: string | null
  name: string
  category: string
  unitLabel: string
  purchaseUnit: string
  unitsPerPurchaseUnit: number
  criticalLevel: number
  maximumLevel: number | null
  storageLocation: string
  notes: string
  withdrawn: boolean
  statusReason: string
  expectedUpdatedAt: string | null
}

export interface LevelsInput {
  id: string
  criticalLevel: number
  maximumLevel: number | null
  storageLocation: string
  expectedUpdatedAt: string
}

export interface ReceiptLineInput {
  itemId: string
  batchNumber: string | null
  expiryDate: string | null
  quantity: number
  inPacks: boolean
  cost: number | null
}

export interface ReceiptInput {
  facilityId: string
  kind: 'DELIVERY' | 'OPENING'
  supplierId: string | null
  invoiceNumber: string
  deliveryNoteNumber: string
  receivedOn: string
  notes: string
  lines: ReceiptLineInput[]
  requestId: string
}

export interface SubmitInput {
  facilityId: string
  destination: Destination
  serviceId: string | null
  priority: Priority
  reason: string
  lines: { itemId: string | null; description: string; unitLabel: string; quantity: number; note: string }[]
  requestId: string
}

export interface ServeInput {
  id: string
  receivedBy: string | null
  items: { requestItemId: string; quantity: number }[]
  requestId: string
}

export interface TransferLineInput {
  movementId: string
  accepted: number
  outcome: Outcome | null
  reason: string
  quarantine: boolean
}
