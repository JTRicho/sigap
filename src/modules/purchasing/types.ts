import type { Database } from '@/core/supabase/database.types'

type Tables = Database['public']['Tables']

export type PurchaseKind = 'HEALTH' | 'GENERAL'
export type PurchasePriority = 'NORMAL' | 'URGENT'
export type Decision = 'APPROVED' | 'REFUSED' | 'CHANGES_REQUESTED'
/** Avis motivé, donné avant la décision du directeur. */
export type Opinion = 'FAVORABLE' | 'UNFAVORABLE' | 'CHANGES_REQUESTED'
/** Qualité au titre de laquelle un avis ou un accord est donné. */
export type Capacity = 'MEDICAL' | 'FINANCE' | 'DIRECTION'
/** Ce que la personne peut faire d'une demande : donner l'avis, décider, ou refuser seulement. */
export type RequestAction = 'ADVISE' | 'DECIDE' | 'REFUSE'

export type RequestRow = Tables['purchase_requests']['Row']
export type RequestItemRow = Tables['purchase_request_items']['Row']
export type ApprovalRow = Tables['purchase_approvals']['Row']
export type SupplierRow = Tables['pharmacy_suppliers']['Row']
export type QuoteRow = Tables['purchase_quotes']['Row']
export type OrderRow = Tables['purchase_orders']['Row']
export type OrderItemRow = Tables['purchase_order_items']['Row']

/** Validation vue dans une liste : juste de quoi savoir ce qui manque. */
export type ApprovalMark = Pick<ApprovalRow, 'capacity' | 'decision' | 'round' | 'decided_by' | 'purchase_order_id'>

export interface PurchaseRequest extends RequestRow {
  service_name: string | null
  requested_by_name: string | null
  priced_by_name: string | null
  ended_by_name: string | null
  item_count: number
  approvals: ApprovalMark[]
  /** Qui doit encore se prononcer, dans l'ordre, calculé par la base (vide si personne). */
  missing: Capacity[]
  /** Calculé par la base pour la personne connectée. */
  action: RequestAction | null
  requested_by_direction: boolean
}

export interface Approval extends ApprovalRow {
  decided_by_name: string | null
}

/** Ligne d'une demande, avec ce qui a déjà été commandé. */
export interface RequestItem extends RequestItemRow {
  quantity_ordered: number
  quantity_left: number
}

export interface RequestDetail {
  request: PurchaseRequest
  items: RequestItem[]
  approvals: Approval[]
}

/** Quelles demandes afficher : à valider, à chiffrer, en cours, terminées. */
export type RequestView = 'TO_DECIDE' | 'TO_PRICE' | 'OPEN' | 'ENDED'

export interface RequestLineInput {
  productId: string | null
  /** Fourniture tenue au magasin, choisie par le magasinier. */
  storeItemId: string | null
  description: string
  unitLabel: string
  quantity: number
  notes: string
}

export interface RequestInput {
  reason: string
  serviceId: string | null
  neededBy: string | null
  priority: PurchasePriority
  /** Article de nature médicale : l'avis est celui du médecin-chef. */
  medical: boolean
  lines: RequestLineInput[]
}

export interface SubmitRequestInput extends RequestInput {
  facilityId: string
  kind: PurchaseKind
  submissionId: string
}

export interface UpdateRequestInput extends RequestInput {
  id: string
  expectedUpdatedAt: string
}

/** Prix estimés saisis par les achats, un par article. */
export interface PriceRequestInput {
  id: string
  prices: { itemId: string; unitPrice: number }[]
  expectedUpdatedAt: string
}

export interface ReturnRequestInput {
  id: string
  reason: string
  expectedUpdatedAt: string
}

export interface DecideRequestInput {
  id: string
  decision: Decision
  reason: string
  expectedUpdatedAt: string
}

export interface AdviseRequestInput {
  id: string
  opinion: Opinion
  reason: string
  /** Version lue : celle du contenu pour un achat médical, celle des prix pour les autres. */
  expectedRound: number
}

/** Demande médicale vue par le médecin-chef : aucun montant. */
export interface MedicalAdvice {
  request_id: string
  request_number: string
  content_round: number
  service_name: string | null
  reason: string
  priority: string
  needed_by: string | null
  requested_at: string
  requested_by_name: string
  status: string
  can_advise: boolean
  /** Dernier avis donné, ou vide. */
  opinion: string | null
  opinion_reason: string | null
  advised_at: string | null
  advised_by_name: string | null
  items: MedicalAdviceItem[]
}

export interface MedicalAdviceItem {
  description: string
  quantity: number
  unit_label: string
  units_per_unit: number
  notes: string | null
  /** Vides pour un article qui n'est tenu ni au magasin ni à la pharmacie. */
  stock_unit: string | null
  store_available: number | null
  critical_level: number | null
  pharmacy_available: number | null
  pharmacy_minimum: number | null
}

/** Article du magasin à son seuil critique, et la quantité à proposer. */
export interface StoreNeed {
  item_id: string
  product_id: string | null
  kind: string
  name: string
  unit_label: string
  stock_unit: string
  units_per_unit: number
  critical_level: number
  quantity_available: number
  suggested_quantity: number
}

/** Dernier prix payé pour un article d'une demande. */
export interface LastPrice {
  request_item_id: string
  unit_price: number
  order_date: string
  supplier_name: string
}

/** Produit de la pharmacie, tel qu'il s'achète. */
export interface HealthProduct {
  id: string
  name: string
  code: string
  dispensing_unit: string
  purchase_unit: string | null
  units_per_purchase_unit: number
}

/** Produit passé sous son stock minimum. Le générateur de types croit toutes les colonnes non nulles. */
export interface PurchaseNeed {
  product_id: string
  name: string
  unit_label: string
  quantity_available: number
  minimum_stock: number
  quantity_expected: number
  suggested_quantity: number
  last_unit_cost: number | null
}

export interface ServiceOption {
  id: string
  name: string
}

export interface PurchasingSettings {
  highValueThreshold: number
  orderTolerancePercent: number
  quotesRequired: number
}

export interface GeneralSupplierInput {
  id: string | null
  name: string
  supplierType: string
  suspended: boolean
  statusReason: string
  taxId: string
  address: string
  phone: string
  email: string
  contactName: string
  contactPhone: string
  /** Texte saisi : vide = non convenu. */
  paymentDays: string
  notes: string
  expectedUpdatedAt: string | null
}

export interface Quote extends QuoteRow {
  recorded_by_name: string | null
}

export interface QuoteInput {
  requestId: string
  supplierId: string
  totalAmount: number
  quotedOn: string
  reference: string
  validUntil: string | null
  deliveryDays: number | null
  notes: string
}

/** Déjà commandé, et plafond des commandes sans nouvelle validation. */
export interface RequestBudget {
  committed: number
  authorized: number
}

/** Livraison d'une commande : rien reçu, reçue en partie, entièrement reçue. */
export type DeliveryState = 'NONE' | 'PARTIAL' | 'COMPLETE'

export interface PurchaseOrder extends OrderRow {
  ordered_by_name: string | null
  requested_by_name: string | null
  ended_by_name: string | null
  reopened_by_name: string | null
  request_number: string
  request_reason: string
  /** Montant validé de la demande. */
  request_total: number
  /** Commande d'articles médicaux. */
  medical: boolean
  /** Montant à partir duquel il faut comparer des devis, figé sur la demande. */
  approval_threshold: number
  /** Accords encore attendus (vide si la commande n'est pas à valider). */
  missing: Capacity[]
  /** La personne connectée peut décider maintenant (calculé par la base). */
  can_decide: boolean
  delivery: DeliveryState
  /** Soldée, mais une réception annulée depuis reste à ressaisir. */
  correctable: boolean
}

export interface OrderItem extends OrderItemRow {
  /** Modèle, marque, dimensions… écrits par le demandeur. */
  asked_notes: string | null
  /** Prix estimé dans la demande, taxes comprises, pour une unité d'achat. */
  estimated_unit_price: number
  /** En unités de stock (unités d'achat × units_per_unit). */
  units_received: number
  units_left: number
}

/** Réception d'une commande : bon BR, ou réception REC de la pharmacie. */
export interface OrderReceipt {
  id: string
  number: string
  received_on: string
  received_by_name: string | null
  created_at: string
  cancelled_at: string | null
  cancel_reason: string | null
  lines: ReceiptContent[]
}

/** Ce qu'une réception contient (achats hors pharmacie ; la pharmacie tient ses lots). */
export interface ReceiptContent {
  description: string
  unit_label: string
  quantity_received: number
  quantity_rejected: number
  reject_reason: string | null
}

export interface FacilityContact {
  name: string
  legal_name: string | null
  tax_id: string | null
  registration_number: string | null
  address: string | null
  phone: string | null
  email: string | null
}

export interface OrderDetail {
  order: PurchaseOrder
  items: OrderItem[]
  approvals: Approval[]
  receipts: OrderReceipt[]
  /** Lu seulement par les achats. */
  supplier: SupplierRow | null
  facility: FacilityContact | null
  /** Devis retenu, lu seulement par les achats. */
  quote: Pick<QuoteRow, 'quote_reference' | 'quoted_on'> | null
}

/** Quelles commandes afficher : à valider par moi, en cours, toutes sur une période. */
export type OrderView = 'TO_DECIDE' | 'OPEN' | 'ALL'

export interface OrderLineInput {
  requestItemId: string
  quantity: number
  /** Hors taxes, FCFA entiers. */
  unitPrice: number
  taxRate: number
}

export interface CreateOrderInput {
  requestId: string
  supplierId: string
  lines: OrderLineInput[]
  deliveryFee: number
  /** Total affiché : la base refuse s'il ne correspond pas au sien. */
  expectedTotal: number
  expectedOn: string | null
  selectionReason: string
  notes: string
  submissionId: string
}

/** Livraison hors pharmacie attendue, sans les prix. */
export interface Delivery {
  order_id: string
  order_number: string
  supplier_name: string
  order_date: string
  expected_on: string | null
  requester_name: string
  can_receive: boolean
  lines: DeliveryLine[]
}

export interface DeliveryLine {
  order_item_id: string
  description: string
  unit_label: string
  quantity_ordered: number
  quantity_received: number
  quantity_left: number
}

/** Livraison hors pharmacie déjà notée, sans les prix. */
export interface RecentReceipt {
  receipt_id: string
  receipt_number: string
  order_id: string
  order_number: string
  supplier_name: string
  received_on: string
  delivery_note_number: string | null
  notes: string | null
  received_by_name: string
  created_at: string
  cancelled_at: string | null
  cancel_reason: string | null
  can_cancel: boolean
  lines: ReceiptContent[]
}

export interface ReceiveOrderInput {
  orderId: string
  receivedOn: string
  deliveryNoteNumber: string
  notes: string
  lines: { orderItemId: string; received: number; rejected: number; rejectReason: string }[]
  submissionId: string
}

export type InvoiceRow = Tables['supplier_invoices']['Row']
export type InvoiceItemRow = Tables['supplier_invoice_items']['Row']

/** Écart calculé par la base entre une facture et sa commande, les livraisons ou une autre facture. */
export interface InvoiceIssue {
  code: 'OVER_ORDERED' | 'OVER_RECEIVED' | 'PRICE' | 'NOT_ORDERED' | 'DELIVERY_FEE' | 'ORDER_CANCELLED' | 'ORDER_OPEN' | 'SUPPLIER_SUSPENDED'
    | 'OVER_TOTAL' | 'AIB' | 'SPLIT' | 'DUPLICATE' | 'ALREADY_REFUSED' | 'ALREADY_APPROVED' | 'SESSIONS' | 'SESSION_AMOUNT'
  line: number | null
  description: string | null
  expected: number | null
  actual: number | null
  detail: string | null
}

export interface SupplierInvoice extends InvoiceRow {
  recorded_by_name: string | null
  finance_by_name: string | null
  direction_by_name: string | null
  ended_by_name: string | null
  order_number: string | null
  /** Facture d'un prestataire du personnel : la personne et le mois de ses vacations. */
  provider?: { employee_id: string; month: string } | null
  /** Accords encore attendus (vide si la facture n'attend plus de décision). */
  missing: Capacity[]
  /** La personne connectée peut décider maintenant (calculé par la base). */
  can_decide: boolean
  issues: InvoiceIssue[]
  /** Sans commande : réception de la pharmacie qui porte ce numéro de facture. */
  pharmacy_receipt: string | null
  /** Facture refusée ou annulée que celle-ci corrige : « FF-…, refusée : motif ». */
  replaces: string | null
  /** Une autre facture a corrigé celle-ci. */
  replaced: boolean
  /** Déjà payé, et engagé dans un paiement en cours. */
  paid_amount: number
  in_progress_amount: number
}

export interface InvoiceDetail {
  invoice: SupplierInvoice
  items: InvoiceItemRow[]
}

/** Quelles factures afficher : à valider par moi, en attente, refusées, à payer, toutes sur une période. */
export type InvoiceView = 'TO_DECIDE' | 'WAITING' | 'REFUSED' | 'DUE' | 'ALL'

/** Reçu et déjà facturé d'un article de commande, en unités d'achat. */
export interface ItemInvoicing {
  order_item_id: string
  quantity_received: number
  quantity_invoiced: number
}

/** Commande partie et pas encore entièrement facturée. */
export interface OrderToInvoice {
  order_id: string
  order_number: string
  supplier_id: string
  supplier_name: string
  order_date: string
  amount_to_invoice: number
  /** Des articles reçus attendent leur facture ; sinon rien n'est encore livré. */
  delivered: boolean
}

export interface SupplierBalance {
  supplier_id: string
  supplier_name: string
  approved_count: number
  approved_amount: number
  overdue_amount: number
  next_due_date: string | null
  waiting_count: number
  waiting_amount: number
}

export interface RecordInvoiceInput {
  facilityId: string
  supplierId: string
  reference: string
  invoiceDate: string
  dueDate: string
  orderId: string | null
  subject: string
  notes: string
  lines: { orderItemId: string | null; description: string; quantity: number; unitPrice: number; taxRate: number }[]
  deliveryFee: number
  aib: number
  /** Remise en bas de facture ou acompte déjà facturé, taxes comprises. */
  deduction: number
  pricesIncludeTax: boolean
  /** Total imprimé sur la facture. */
  total: number
  /** Facture refusée ou annulée que celle-ci corrige. */
  replacesId: string | null
  submissionId: string
}
