import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']
type Functions = Database['public']['Functions']

/**
 * Une ligne de l'état du stock (un produit). Le générateur de types croit non nulles toutes les
 * colonnes d'un RETURNS TABLE : on rétablit celles qui peuvent être vides.
 */
export type StockRow = Omit<Functions['pharmacy_stock']['Returns'][number], 'inn' | 'form' | 'strength' | 'maximum_stock' | 'next_expiry'> & {
  inn: string | null
  form: string | null
  strength: string | null
  maximum_stock: number | null
  next_expiry: string | null
}

export type BatchStatus = 'AVAILABLE' | 'QUARANTINE' | 'SUSPENDED' | 'RECALLED' | 'DAMAGED'
export type ExitType = 'LOSS' | 'DAMAGE' | 'EXPIRY' | 'RECALL'
export type MovementType =
  | 'RECEIPT' | 'RECEIPT_CANCEL' | 'ISSUE_SERVICE' | 'ISSUE_PATIENT' | 'SERVICE_RETURN' | 'TRANSFER_OUT' | 'TRANSFER_IN'
  | 'LOSS' | 'DAMAGE' | 'EXPIRY' | 'RECALL' | 'ADJUSTMENT'

export type ProductRow = Tables['pharmacy_products']['Row']
export type BatchRow = Tables['pharmacy_batches']['Row']
export type MovementRow = Tables['pharmacy_stock_movements']['Row']

/** Mouvement affiché dans l'historique d'un lot. */
export interface BatchMovement extends MovementRow {
  performed_by_name: string | null
}

/** Produit avec ses lots dans l'établissement. */
export interface ProductStock {
  product: ProductRow
  batches: BatchRow[]
  /** Délai d'alerte avant péremption, en jours (paramètre de la pharmacie, 90 par défaut). */
  expiryAlertDays: number
}

export interface BatchStatusInput {
  batchId: string
  status: BatchStatus
  reason: string
  expectedUpdatedAt: string
}

export interface StockExitInput {
  batchId: string
  type: ExitType
  /** Vide pour péremption ou rappel = tout le reste du lot. */
  quantity: number | null
  reason: string
  occurredOn: string | null
  documentReference: string
  requestId: string
}

export type SupplierRow = Tables['pharmacy_suppliers']['Row']
export type ResponsibleRow = Tables['pharmacy_responsibles']['Row']
export type ProductCategory = 'MEDICATION' | 'MEDICAL_DEVICE' | 'CONSUMABLE' | 'REAGENT' | 'LAB_PRODUCT' | 'OTHER'
export type ProductStatus = 'ACTIVE' | 'SUSPENDED' | 'WITHDRAWN'
export type SupplierType = 'WHOLESALER' | 'MANUFACTURER' | 'CENTRAL_PURCHASING' | 'OTHER'
export type SupplierStatus = 'APPROVED' | 'TO_CONFIRM' | 'PENDING' | 'SUSPENDED'
/** Fournisseur avec le nom de qui a donné chaque accord (médecin-chef, puis directeur). */
export type SupplierWithApprovers = SupplierRow & { first_approver_name: string | null; approver_name: string | null }

/** Fiche produit telle que la saisit le pharmacien (champs vides = non renseignés). */
export interface ProductInput {
  id: string | null
  code: string
  name: string
  category: ProductCategory
  dispensingUnit: string
  form: string
  strength: string
  inn: string
  brandName: string
  medicationId: string | null
  requiresPrescription: boolean
  storageConditions: string
  purchaseUnit: string
  unitsPerPurchaseUnit: number
  minimumStock: number
  maximumStock: number | null
  status: ProductStatus
  statusReason: string
  /** Pourquoi le conditionnement d'achat ou son contenu change. */
  changeReason: string
  expectedUpdatedAt: string | null
  /** Produit du répertoire national (ABMed) dont vient la fiche. */
  nationalProductId: string | null
}

export interface SupplierInput {
  id: string | null
  name: string
  supplierType: SupplierType
  status: SupplierStatus
  authorizationReference: string
  authorizationExpiresOn: string
  statusReason: string
  taxId: string
  address: string
  phone: string
  email: string
  contactName: string
  contactPhone: string
  notes: string
  expectedUpdatedAt: string | null
}

/** Désignation du pharmacien responsable, avec les noms. */
export interface Responsible extends ResponsibleRow {
  pharmacist_name: string | null
  designated_by_name: string | null
}

export interface PharmacistChoice {
  id: string
  name: string
  /** Fin du rôle de pharmacien (null = sans fin). */
  validTo: string | null
}

export type ReceiptRow = Tables['pharmacy_receipts']['Row']

/** Réception avec les noms du fournisseur et des personnes. */
export interface Receipt extends ReceiptRow {
  supplier_name: string | null
  received_by_name: string | null
  cancelled_by_name: string | null
}

/** Une ligne d'une réception : un mouvement RECEIPT et son lot. */
export interface ReceiptLine {
  id: string
  quantity: number
  unit_cost: number | null
  product_id: string
  product_name: string | null
  product_code: string | null
  dispensing_unit: string | null
  batch_id: string
  batch_number: string | null
  expiry_date: string | null
  manufactured_on: string | null
  batch_status: string | null
  batch_available: number | null
  /** Le lot a bougé depuis cette réception (sortie, autre réception…) : elle ne s'annule plus. */
  batch_moved: boolean
}

export interface ReceiptDetail {
  receipt: Receipt
  lines: ReceiptLine[]
}

/** Ligne saisie (dates déjà converties au format AAAA-MM-JJ). */
export interface ReceiptLineInput {
  productId: string
  batchNumber: string
  expiryDate: string
  manufacturedOn: string | null
  /** Quantité en unités de délivrance, ou en conditionnements d'achat selon `inPacks`. */
  quantity: number
  inPacks: boolean
  /** Coût d'achat (FCFA entiers), par unité ou par conditionnement selon `inPacks`. */
  cost: number | null
  quarantine: boolean
}

export interface ReceiptInput {
  facilityId: string
  supplierId: string
  invoiceNumber: string
  deliveryNoteNumber: string
  orderReference: string
  receivedOn: string
  notes: string
  lines: ReceiptLineInput[]
  requestId: string
}

export type RequestStatus =
  | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED' | 'PARTIALLY_SERVED' | 'SERVED' | 'REFUSED' | 'UNAVAILABLE' | 'CANCELLED' | 'CLOSED'
export type ItemDecision = 'PENDING' | 'APPROVED' | 'PARTIAL' | 'REFUSED' | 'UNAVAILABLE'
export type RequestPriority = 'NORMAL' | 'URGENT'

export type RequestRow = Tables['pharmacy_requests']['Row']
export type RequestItemRow = Tables['pharmacy_request_items']['Row']
export type HandoverRow = Tables['pharmacy_handovers']['Row']

export interface RequestPatient {
  id: string
  last_name: string
  first_name: string
  patient_number: string
}

/** Demande avec les noms utiles à l'affichage. */
export interface PharmacyRequest extends RequestRow {
  service_name: string | null
  requested_by_name: string | null
  reviewed_by_name: string | null
  closed_by_name: string | null
  patient: RequestPatient | null
  item_count: number
}

export interface RequestItem extends RequestItemRow {
  product_name: string | null
  product_code: string | null
  dispensing_unit: string | null
}

/** Ligne d'une remise : lot sorti (visible seulement de qui voit le stock). */
export interface HandoverLine {
  request_item_id: string | null
  quantity: number
  batch_number: string | null
  expiry_date: string | null
}

export interface Handover extends HandoverRow {
  handed_by_name: string | null
  received_by_name: string | null
  lines: HandoverLine[]
}

export type ReturnRow = Tables['pharmacy_returns']['Row']

/** Retour à la pharmacie, avec les noms (lot : seulement pour qui voit le stock). */
export interface PharmacyReturn extends ReturnRow {
  returned_by_name: string | null
  received_by_name: string | null
  batch_number: string | null
}

export interface RequestDetail {
  request: PharmacyRequest
  items: RequestItem[]
  handovers: Handover[]
  returns: PharmacyReturn[]
}

export interface RecordReturnInput {
  requestItemId: string
  batchId: string
  quantity: number
  returnedBy: string
  accept: boolean
  storageConfirmed: boolean
  reason: string
  requestId: string
}

export type AvailabilityRow = Functions['pharmacy_availability']['Returns'][number]

export interface CareService {
  id: string
  name: string
}

export interface RequestLineInput {
  productId: string
  quantity: number
  note: string
}

export interface SubmitRequestInput {
  facilityId: string
  serviceId: string
  reason: string
  priority: RequestPriority
  patientId: string | null
  encounterId: string | null
  surgeryId: string | null
  deliveryId: string | null
  /** Soin du plan de soins pour lequel l'infirmier demande ces articles. */
  careId?: string | null
  lines: RequestLineInput[]
  requestId: string
}

export interface UpdateRequestInput {
  id: string
  reason: string
  priority: RequestPriority
  lines: RequestLineInput[]
  expectedUpdatedAt: string
}

/** Soignant qui peut recevoir une remise (pharmacy_receivers). */
export type Receiver = Functions['pharmacy_receivers']['Returns'][number]

/** Décision du pharmacien sur une ligne : quantité autorisée (0 = refus ou rupture) et motif. */
export interface ReviewLineInput {
  itemId: string
  quantity: number
  decision: 'REFUSED' | 'UNAVAILABLE' | null
  note: string
}

export interface ReviewRequestInput {
  id: string
  decision: 'APPROVE' | 'REFUSE' | 'REQUEST_CHANGES'
  expectedUpdatedAt: string
  items: ReviewLineInput[] | null
  note: string
}

export interface ServeRequestInput {
  id: string
  items: { itemId: string; quantity: number }[]
  receivedBy: string
  requestId: string
}

/** Produit remis pour un patient, restant à administrer ou à rapporter. */
export type PatientItem = Functions['pharmacy_patient_items']['Returns'][number]
/** Dotation d'un service (demandes générales) restant à utiliser. */
export type ServiceItem = Functions['pharmacy_service_items']['Returns'][number]
/** Lot remis pour une ligne, encore au service. */
export type ItemBatch = Functions['pharmacy_item_batches']['Returns'][number]
/** Administration notée au dossier d'un patient. */
export type PatientAdministration = Functions['pharmacy_patient_administrations']['Returns'][number]

export interface RecordAdministrationInput {
  requestItemId: string
  quantity: number
  patientId: string
  administeredAt: string | null
  note: string
  batchId: string | null
  requestId: string
}

// ---------------------------------------------------------------------------
// Inventaires
// ---------------------------------------------------------------------------
export type InventoryRow = Tables['pharmacy_inventories']['Row']
export type InventoryLineRow = Tables['pharmacy_inventory_lines']['Row']
export type InventoryStatus = 'OPEN' | 'SUBMITTED' | 'APPROVED' | 'CANCELLED'
export type VarianceCategory =
  | 'COUNT_ERROR' | 'RECORDING_ERROR' | 'LOSS' | 'BREAKAGE' | 'EXPIRED' | 'THEFT_SUSPECTED' | 'UNEXPLAINED' | 'SURPLUS'

/** Inventaire avec le nom des personnes qui l'ont mené. */
export interface Inventory extends InventoryRow {
  started_by_name: string | null
  submitted_by_name: string | null
  returned_by_name: string | null
  approved_by_name: string | null
  cancelled_by_name: string | null
}

/** Ligne de comptage avec son lot et son produit (stock actuel du lot pour estimer l'écart). */
export interface InventoryLine extends InventoryLineRow {
  product_name: string | null
  product_code: string | null
  dispensing_unit: string | null
  batch_number: string | null
  expiry_date: string | null
  batch_status: BatchStatus | null
  batch_available: number | null
  counted_by_name: string | null
}

export interface InventoryDetail {
  inventory: Inventory
  lines: InventoryLine[]
}

export interface StartInventoryInput {
  facilityId: string
  productIds: string[]
  countedOn: string
  note: string
  requestId: string
}

export interface InventoryCountInput {
  lineId: string
  quantity: number
  /** Heure du comptage physique (ISO) : la base relève le stock théorique à cet instant. */
  countedAt: string
  reason: string
  category: VarianceCategory | ''
}

// ---------------------------------------------------------------------------
// États et tableau de bord (le générateur croit non nulles les colonnes des RETURNS TABLE :
// l'affichage prévoit toujours une valeur absente).
// ---------------------------------------------------------------------------
export type DashboardRow = Functions['pharmacy_dashboard']['Returns'][number]
export type BatchReportRow = Functions['pharmacy_batch_report']['Returns'][number]
export type ReceiptReportRow = Functions['pharmacy_receipt_report']['Returns'][number]
export type MovementReportRow = Functions['pharmacy_movement_report']['Returns'][number]
export type ServiceIssueRow = Functions['pharmacy_service_issue_report']['Returns'][number]
export type ActConsumptionRow = Functions['pharmacy_act_consumption_report']['Returns'][number]
export type PatientConsumptionRow = Functions['pharmacy_patient_consumption_report']['Returns'][number]
export type InventoryReportRow = Functions['pharmacy_inventory_report']['Returns'][number]

/** Consommation d'un service sur la période (tableau de bord). */
export interface DashboardServiceIssue {
  service_id: string
  service_name: string
  quantity: number
  value: number
}

export interface ReportPeriod {
  from: string
  to: string
}

export type NationalProductStatus = 'VALID' | 'EXPIRED' | 'UNKNOWN' | 'REMOVED'

/** Produit du répertoire national, avec l'état de son autorisation à la date du jour. */
export interface NationalProductRow {
  id: string
  authorization_number: string
  designation: string
  inn: string | null
  holder: string | null
  country: string | null
  wholesale_price: number | null
  expires_on: string | null
  is_vaccine: boolean
  status: NationalProductStatus
  /** Fiche de la pharmacie déjà créée depuis ce produit. */
  pharmacy_product_id: string | null
  pharmacy_product_name: string | null
  total_count: number
}

export interface NationalProductSearch {
  query: string
  status: NationalProductStatus | ''
  vaccinesOnly: boolean
  page: number
}

export type NationalProductImport = Database['public']['Tables']['national_product_imports']['Row']
export type NationalProduct = Database['public']['Tables']['national_products']['Row']

/** Ligne du fichier à importer, telle que la base l'attend. */
export interface NationalProductLine {
  designation: string
  inn: string | null
  holder: string | null
  country: string | null
  price: string | null
  number: string
  expires_on: string | null
  vaccine: boolean
}
