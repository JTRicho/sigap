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

type StockNulls = 'location_code' | 'stock_places' | 'subcategory' | 'purchase_unit' | 'issue_unit' | 'consumption_unit' | 'home_location_id' | 'storage_instructions' | 'rule_updated_at' | 'next_expiry'
type StockNumberNulls = 'safety_level' | 'minimum_level' | 'maximum_level' | 'lead_days' | 'reorder_quantity' | 'expiry_days'
/** Une alerte du magasin ; les quatre premières et la dernière portent sur un article. */
export type AlertKey = 'OUT_OF_STOCK' | 'CRITICAL' | 'MINIMUM' | 'EXPIRED' | 'EXPIRING' | 'HELD' | 'DELIVERY' | 'PURCHASE' | 'NO_LEVEL'
/** Numéro de lot à l'entrée ; vide sur un article ou une sous-catégorie : comme sa catégorie. */
export type LotTracking = 'REQUIRED' | 'OPTIONAL' | 'NONE'
type StockResult = Functions['store_stock']['Returns'][number]
export type StockRow = Omit<StockResult, StockNulls | StockNumberNulls | 'units' | 'alerts' | 'lot_tracking' | 'own_lot_tracking'> & { [K in StockNulls]: string | null } & { [K in StockNumberNulls]: number | null }
  & { units: ItemUnit[]; alerts: AlertKey[]; lot_tracking: LotTracking; own_lot_tracking: LotTracking | null }
type AvailabilityResult = Functions['store_availability']['Returns'][number]
export type AvailabilityRow = Omit<AvailabilityResult, 'subcategory' | 'issue_unit'> & { subcategory: string | null; issue_unit: string | null }

/** Ce que vaut une autre unité pour un article : 1 carton = 1000 gants ; `smaller`, l'inverse : 1 flacon = 500 millilitres. */
export interface ItemUnit { unit: string; units: number; smaller: boolean }
export type Receiver = Functions['store_receivers']['Returns'][number]
export type PharmacyNeed = Functions['pharmacy_store_needs']['Returns'][number]
export type HandoverLine = Omit<Functions['store_handover_lines']['Returns'][number], 'location_code'> & { location_code?: string | null }

/** Pour qui sort l'article : un service (fournitures) ou la pharmacie (produits médicaux). */
export type Destination = 'SERVICE' | 'PHARMACY'
export type Priority = 'NORMAL' | 'URGENT'
export type ExitType = 'INTERNAL_USE' | 'LOSS' | 'DAMAGE' | 'EXPIRY' | 'DESTRUCTION' | 'SUPPLIER_RETURN' | 'OTHER_EXIT'
/** Type de mouvement auquel un motif est rattaché. */
export type ReasonType = ExitType | HoldType | 'DELIVERY' | 'OPENING' | 'RETURN' | 'ISSUE_SERVICE' | 'TRANSFER_PHARMACY' | 'PUT_AWAY' | 'MOVE' | 'STORE_TRANSFER'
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
  /** Bon de commande livré, s'il y en a un. */
  order_number: string | null
  line_count: number
}

export interface ReceiptLine extends StoreLotRow {
  /** Emplacement choisi à l'entrée. */
  entry_code: string | null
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
}

export interface Movement extends StoreMovementRow {
  performed_by_name: string | null
  batch_number: string | null
  /** Emplacement où l'article est entré ou d'où il est sorti. */
  location_code: string | null
  /** D'où vient un article déplacé ; vide : il était à ranger. */
  from_code: string | null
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
  categoryId: string
  unitLabel: string
  purchaseUnit: string
  unitsPerPurchaseUnit: number
  /** Premiers seuils, à la création seulement. */
  criticalLevel: number | null
  maximumLevel: number | null
  notes: string
  withdrawn: boolean
  statusReason: string
  expectedUpdatedAt: string | null
  facilityId: string
}

export interface RuleInput {
  facilityId: string
  itemId: string
  watched: boolean
  critical: number
  safety: number | null
  minimum: number | null
  maximum: number | null
  leadDays: number | null
  reorder: number | null
  reason: string
  expectedUpdatedAt: string | null
}

export type CategoryRule = Tables['store_category_rules']['Row']
export interface CategoryRuleInput {
  facilityId: string
  categoryId: string
  locationId: string | null
  instructions: string
  lotTracking: LotTracking | null
  reason: string
  expectedUpdatedAt: string | null
}

export type AlertSetting = Omit<Functions['store_alerts']['Returns'][number], 'alert_key' | 'updated_at'> & { alert_key: AlertKey; updated_at: string | null }

export type HoldType = 'QUARANTINE' | 'BLOCKED'
export type LotState = 'USABLE' | 'QUARANTINE' | 'BLOCKED' | 'RECALLED' | 'EXPIRED'
type LotNulls = 'batch_number' | 'expiry_date' | 'places' | 'hold_id' | 'hold_label' | 'hold_reason' | 'held_at' | 'held_by_name'
export type LotStateRow = Omit<Functions['store_lot_states']['Returns'][number], LotNulls | 'state' | 'hold_type'> & { [K in LotNulls]: string | null } & { state: LotState; hold_type: HoldType | null }
type HoldNulls = 'batch_number' | 'reason_label' | 'ended_at' | 'ended_by_name' | 'end_reason'
export type LotHoldRow = Omit<Functions['store_lot_hold_history']['Returns'][number], HoldNulls | 'hold_type'> & { [K in HoldNulls]: string | null } & { hold_type: HoldType }

export type HeldBatch = Omit<Functions['store_held_batches']['Returns'][number], 'hold_type' | 'hold_label'> & { hold_type: HoldType; hold_label: string | null }

export type Counted = Pick<ItemUnit, 'unit' | 'units'>

export interface ReceiptLineInput {
  itemId: string
  batchNumber: string | null
  expiryDate: string | null
  quantity: number
  /** Conditionnement dans lequel la quantité et le coût sont donnés, avec le contenu affiché ; null : l'unité de l'article. */
  counted: Counted | null
  cost: number | null
  /** Où l'article est rangé ; null : à ranger plus tard. */
  locationId: string | null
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

/** Article d'une commande que le magasin attend. Sans fiche du magasin : matériel ou article hors stock, seulement compté. */
export type DeliveryItem = Pick<Functions['store_deliveries']['Returns'][number],
  'order_item_id' | 'description' | 'unit_label' | 'units_per_unit' | 'quantity_ordered' | 'units_received' | 'units_left' | 'packaging_changed'>
  & { store_item_id: string | null; stock_unit: string | null; lot_tracking: LotTracking | null }

export interface StoreDelivery {
  order_id: string
  order_number: string
  supplier_name: string
  /** Produits de santé : lot et péremption obligatoires. */
  health: boolean
  medical: boolean
  order_date: string
  expected_on: string | null
  /** Date prévue, sinon celle que donne le délai habituel des articles. */
  due_on: string | null
  is_late: boolean
  requester_name: string
  service_name: string | null
  can_receive: boolean
  items: DeliveryItem[]
}

/** Ce que la livraison a créé : une entrée en stock, un bon pour le matériel et les refus, ou les deux. */
export interface NotedDelivery {
  entryId: string | null
  entryNumber: string | null
  otherNumber: string | null
}

export interface ReceiveDeliveryInput {
  orderId: string
  invoiceNumber: string
  deliveryNoteNumber: string
  receivedOn: string
  notes: string
  submissionId: string
  lines: {
    orderItemId: string; quantity: number; inPacks: boolean; batchNumber: string | null; expiryDate: string | null; rejected: number; rejectReason: string; locationId: string | null
  }[]
}

export interface SubmitInput {
  facilityId: string
  destination: Destination
  serviceId: string | null
  priority: Priority
  reason: string
  lines: { itemId: string | null; description: string; unitLabel: string; quantity: number; counted: Counted | null; note: string }[]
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

// ---------------------------------------------------------------- paramètres
export type LocationRow = Tables['store_locations']['Row']
export type CodeRule = Functions['store_code_rules_in_use']['Returns'][number]
type PlaceNulls = 'location_id' | 'location_code' | 'location_name' | 'batch_number' | 'expiry_date'
type Nullable<T, K extends PropertyKey> = Omit<T, Extract<K, keyof T>> & { [P in Extract<K, keyof T>]: T[P] | null }
/** Part d'un lot à un endroit, dans l'ordre où elle sortira ; sans emplacement : à ranger. */
export type PlaceRow = Nullable<Functions['store_item_places']['Returns'][number], PlaceNulls>
export type ContentRow = Nullable<Functions['store_location_contents']['Returns'][number], PlaceNulls>
export type LocationCount = Nullable<Functions['store_location_counts']['Returns'][number], PlaceNulls>

export interface PlannedPlace {
  item_id: string
  item_name: string
  location_id: string
  is_primary: boolean
}

export interface LocationInput {
  facilityId: string
  id: string | null
  parentId: string | null
  level: number
  code: string
  name: string
  description: string
  expectedUpdatedAt: string | null
}

export interface DestinationRow {
  id: string
  code: string
  name: string
  service_type: string
  description: string | null
  manager_id: string | null
  manager_name: string | null
  store_destination: boolean
  store_managed: boolean
  updated_at: string
}

export interface DestinationInput {
  facilityId: string
  id: string | null
  code: string
  name: string
  serviceType: string
  description: string
  managerId: string
  expectedUpdatedAt: string | null
}

export type HistorySection = 'LOCATIONS' | 'CODE_RULES' | 'ITEM_LOCATIONS' | 'DESTINATIONS' | 'ITEMS' | 'UNITS' | 'CATEGORIES' | 'RULES' | 'CATEGORY_RULES' | 'LOTS' | 'ALERTS' | 'REASONS'
export type HistoryValue = string | number | boolean | number[] | null
export interface HistoryChange {
  field: string
  before: HistoryValue
  after: HistoryValue
}
export interface HistoryRow {
  id: number
  occurred_at: string
  author: string
  section: HistorySection
  action: string
  label: string | null
  changes: HistoryChange[]
  reason: string | null
}
export interface HistoryFilter {
  facilityId: string
  section: string
  search: string
  from: string
  to: string
}

export type UnitRow = Tables['store_units']['Row']
export type CategoryRow = Tables['store_categories']['Row']
export type CategoryKind = 'MEDICAL' | 'GENERAL'

export interface UnitInput { id: string | null; name: string; description: string; expectedUpdatedAt: string | null }

export interface CategoryInput {
  id: string | null
  kind: CategoryKind
  parentId: string
  code: string
  name: string
  description: string
  expectedUpdatedAt: string | null
}

/** Unités d'un article, telles que réglées, et celles d'avant. */
export interface ItemSheet {
  item_id: string
  product_id: string | null
  kind: CategoryKind
  name: string
  status: string
  updated_at: string
  unit_label: string
  purchase_unit: string | null
  issue_unit: string | null
  consumption_unit: string | null
  category_id: string
  can_edit: boolean
  /** Il y a déjà du stock ou des demandes, ou c'est un produit de la pharmacie. */
  unit_locked: boolean
  units: ItemUnit[]
  past: { text: string; from: string; to: string }[]
}

export interface ItemUnitsInput {
  itemId: string
  unitLabel: string
  purchaseUnit: string
  issueUnit: string
  consumptionUnit: string
  units: ItemUnit[]
  reason: string
  expectedUpdatedAt: string
}

/** Activer ou désactiver un réglage : emplacement, destination, unité, catégorie. */
export interface ActiveInput {
  id: string
  active: boolean
  reason: string
  expectedUpdatedAt: string
}

// ---------------------------------------------------------------- motifs, mouvements
export type ReasonRow = Omit<Tables['store_movement_reasons']['Row'], 'movement_type'> & { movement_type: ReasonType }
export interface ReasonInput {
  id: string | null
  type: ReasonType
  name: string
  description: string
  requiresNote: boolean
  isDefault: boolean
  expectedUpdatedAt: string | null
}

type JournalNulls = 'performed_by_name' | 'reason_label' | 'reason' | 'value' | 'batch_number' | 'location_code' | 'from_code' | 'service_name' | 'document_number' | 'supplier_name' | 'returned_by_name' | 'handover_id'
/** Un mouvement du journal ; un déplacement tient sur une ligne. */
export type JournalRow = Nullable<Functions['store_movement_list']['Returns'][number], JournalNulls>
export interface JournalFilter {
  facilityId: string
  types: string[]
  reasonId: string
  itemId: string
  search: string
  from: string
  to: string
}

type ReturnableNulls = 'received_by' | 'received_by_name' | 'batch_number' | 'expiry_date' | 'location_id'
/** Article remis à un service, qui peut encore revenir. */
export type ReturnableRow = Omit<Nullable<Functions['store_returnable']['Returns'][number], ReturnableNulls>, 'lot_state'> & { lot_state: LotState }
export interface ReturnInput {
  movementId: string
  quantity: number
  returnedBy: string
  reasonId: string | null
  note: string
  locationId: string | null
  requestId: string
}
