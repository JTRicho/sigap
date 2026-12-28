import type { Database } from '@/core/supabase/database.types'
import type { CareType, RoomType } from '@/modules/hospitalization/types'

type Tables = Database['public']['Tables']
type Functions = Database['public']['Functions']
export type CashSession = Tables['cash_sessions']['Row']
export type CashRegister = Tables['cash_registers']['Row']
/**
 * Acte du catalogue. forfait (rempli par la caisse) : forfait du bloc ou d'accouchement, qui se facture seulement depuis
 * son intervention ou son accouchement (jamais ajouté à la main).
 */
export type CatalogItem = Tables['service_catalog']['Row'] & { forfait?: boolean }
export type PaymentMethod = Tables['payment_methods']['Row']
export type Invoice = Tables['invoices']['Row']
export type InvoiceItem = Tables['invoice_items']['Row']
export type Payment = Tables['payments']['Row']

/** Un encaissement de la session, avec le patient, le mode et la facture. */
export interface SessionPayment {
  id: string
  payment_number: string
  amount: number
  status: string
  paid_at: string
  /** Qui a encaissé (on n'annule pas son propre encaissement). */
  received_by: string
  /** Paiement annulé : motif et responsable. */
  cancel_reason: string | null
  cancelled_by_name: string | null
  method_name: string
  method_type: string
  patient_name: string
  invoice_id: string | null
  invoice_number: string | null
  /** Facture annulée ou déjà remboursée : plus rien à rendre. */
  invoice_cancelled: boolean
  /** Le directeur financier a déjà ordonné le remboursement. */
  refund_ordered: boolean
}

/** Ligne en préparation à l'écran (avant encaissement). */
export interface DraftLine {
  serviceId: string
  quantity: number
}

/** Réponse de create_invoice_and_pay. */
export interface PaymentResult {
  invoice_id: string
  invoice_number: string
  status: string
  payment_id: string
  payment_number: string
  total_amount: number
  amount_received: number | null
  change_given: number | null
}

/** Tout ce qu'il faut pour imprimer un reçu. */
/** Assureur d'une facture assurée, et la carte présentée. */
export interface InvoiceInsurer {
  code: string
  name: string
  cardNumber: string | null
  policyNumber?: string | null
  /** Entreprise ou personne qui a souscrit le contrat (assuré principal). */
  subscriberName?: string | null
}

/** Ligne du devis de la caisse (prix et parts calculés par la base). */
export interface InvoiceQuoteLine {
  service_id: string
  quantity: number
  price_type: 'INSURED' | 'UNINSURED'
  unit_price: number
  tax_rate: number
  line_total: number
  coverage_rate: number
  insurer_amount: number
  patient_amount: number
}

/** Réponse de quote_invoice. */
export interface InvoiceQuote {
  insurance: { patient_insurance_id: string; insurer_code: string; insurer_name: string; card_number: string; valid_to: string } | null
  lines: InvoiceQuoteLine[]
  total_amount: number
  insurer_amount: number
  patient_amount: number
  /** Patient marqué assuré mais sans carte valide aujourd'hui : tarif non assuré. */
  insured_without_valid_card: boolean
}

/** Un versement sur une facture : la part du paiement qui la concerne. */
export interface ReceiptPayment {
  id: string
  number: string
  methodName: string
  reference: string | null
  paidAt: string
  amount: number
  /** Versé en avance, avant la facture. */
  isAdvance: boolean
  /** Tout ce qui a été encaissé : une avance peut dépasser ce qui sert à cette facture. */
  fullAmount: number
  isCash: boolean
  sessionId: string
  /** La caisse est encore ouverte : la facture s'annule, elle ne se rembourse pas. */
  sessionOpen: boolean
}

/** Remboursement de la facture : ordonné, ou rendu. */
export interface ReceiptRefund {
  number: string
  status: 'ORDERED' | 'PAID'
  amount: number
  receivedBy: string | null
  paidAt: string | null
  methodName: string | null
}

/** Reçu d'une avance de maternité. */
export interface AdvanceReceipt {
  number: string
  status: string
  amount: number
  amountReceived: number | null
  changeGiven: number | null
  methodName: string
  reference: string | null
  paidAt: string
  patient: { last_name: string; first_name: string; middle_name: string | null; patient_number: string }
  receivedByName: string
}

export type RefundToOrder = Functions['refunds_to_order']['Returns'][number]

export interface Receipt {
  insurer: InvoiceInsurer | null
  invoice: Invoice
  items: InvoiceItem[]
  patient: { last_name: string; first_name: string; middle_name: string | null; patient_number: string } | null
  issuedByName: string | null
  payment: (Payment & { method_name: string }) | null
  /** Tous les versements qui comptent pour cette facture (plusieurs pour un forfait payé en plusieurs fois). */
  payments: ReceiptPayment[]
  refund: ReceiptRefund | null
  /** Montant effacé par les dispenses accordées (0 s'il n'y en a pas). */
  waivedAmount: number
  /** Nuits d'hospitalisation payées par cette facture (dates des soirs). */
  nights: string[]
}

export type WaiverReason = 'EMERGENCY' | 'INDIGENT' | 'ABORTED_SURGERY'
export type WaiverStatus = 'REQUESTED' | 'GRANTED' | 'REFUSED' | 'CANCELLED'

/** Une demande de dispense, avec le nom de qui l'a demandée et de qui l'a décidée. */
export interface Waiver {
  id: string
  invoice_id: string
  reason_type: WaiverReason
  request_comment: string
  requested_by: string
  requested_at: string
  requested_by_name: string | null
  status: WaiverStatus
  amount: number | null
  decided_at: string | null
  decided_by_name: string | null
  decision_note: string | null
}

/** Facture encore à payer (ou réglée) avec son reste à payer et ses dispenses. */
export interface InvoiceDue {
  insurer: InvoiceInsurer | null
  invoice: Invoice
  items: InvoiceItem[]
  patient: (NonNullable<Receipt['patient']> & { status?: string }) | null
  amountPaid: number
  amountWaived: number
  balanceDue: number
  waivers: Waiver[]
}

/** Réponse de pay_invoice_balance. */
export interface BalancePaymentResult {
  invoice_id: string
  invoice_number: string
  status: string
  payment_id: string
  amount: number
}

/** Réponse de bill_forfait. */
export interface ForfaitBillResult {
  invoice_id: string
  invoice_number: string
  status: string
  balance_due: number
}

/** Accouchement en cours (avance possible) ou avance pas encore utilisée. */
export interface DeliveryAdvance {
  delivery_id: string
  delivery_number: string
  status: string
  patient_id: string
  patient_name: string
  patient_number: string
  admitted_at: string
  advance_paid: number
  /** null : aucun forfait d'accouchement au catalogue. */
  advance_limit: number | null
  payments: { id: string; payment_number: string; available: number; paid_at: string; received_by: string }[]
}

/** Forfait commencé à payer. */
export type ForfaitToComplete = Functions['forfaits_to_complete']['Returns'][number]

/** Remboursement ordonné par le directeur financier. */
export interface Refund {
  id: string
  refund_number: string
  status: 'ORDERED' | 'PAID' | 'CANCELLED'
  amount: number
  reason: string
  patient_id: string
  patient_name: string
  patient_number: string
  invoice_id: string | null
  invoice_number: string | null
  /** Avance remboursée (sans facture). */
  payment_number: string | null
  paid_with: string | null
  ordered_by: string
  ordered_by_name: string
  ordered_at: string
  method_name: string | null
  reference: string | null
  received_by: string | null
  paid_by_name: string | null
  paid_at: string | null
  cash_session_id: string | null
  cancelled_by_name: string | null
  cancelled_at: string | null
  cancel_reason: string | null
}

/** Réponse de request_invoice_waiver. */
export interface WaiverRequestResult {
  invoice_id: string
  invoice_number: string
  total_amount: number
  waiver_id: string
}

/** Forfait du bloc à facturer : intervention programmée (ou réalisée) sans facture non annulée. */
type SurgeryToBillRow = Functions['surgeries_to_bill']['Returns'][number]
/** Forfait absent du catalogue (acte sans forfait) : colonnes du forfait vides. */
export type SurgeryToBill = Omit<SurgeryToBillRow, 'service_id' | 'service_name' | 'unit_price' | 'tax_rate' | 'service_active'> & {
  service_id: string | null
  service_name: string | null
  unit_price: number | null
  tax_rate: number | null
  service_active: boolean | null
}

/** Forfait d'accouchement à facturer : voie basse née dans l'établissement, sans facture non annulée. */
type DeliveryToBillRow = Functions['deliveries_to_bill']['Returns'][number]
/** Mode sans forfait au catalogue : colonnes du forfait vides. */
export type DeliveryToBill = Omit<DeliveryToBillRow, 'service_id' | 'service_name' | 'unit_price' | 'tax_rate' | 'service_active'
  | 'discharged_at' | 'discharge_destination'> & {
  /** Sortie de la mère (null : encore hospitalisée). */
  discharged_at: string | null
  discharge_destination: string | null
  service_id: string | null
  service_name: string | null
  unit_price: number | null
  tax_rate: number | null
  service_active: boolean | null
}

/** Examen d'une demande à encaisser (prix lus dans le catalogue des prix). */
export interface LabOrderToBillItem {
  service_id: string
  name: string
  unit_price: number
  insured_price: number | null
  tax_rate: number
  service_active: boolean
}

/** Demande d'examens sans facture : urgentes d'abord. */
type LabOrderToBillRow = Functions['lab_orders_to_bill']['Returns'][number]
export type LabOrderToBill = Omit<LabOrderToBillRow, 'items' | 'prescriber_name'> & {
  prescriber_name: string | null
  items: LabOrderToBillItem[]
}

/** Ce que la venue apporte à la caisse : l'acte de son type, et le complément dû après une réorientation. */
export interface VisitBilling {
  visit_type_name: string | null
  /** Vide : venue sans type, ou acte retiré du catalogue. */
  service_id: string | null
  complement: { id: string; service_id: string; amount: number } | null
}

/** Complément à encaisser : patient déjà payé, réorienté vers une consultation plus chère. */
export type VisitComplement = Functions['visit_complements_to_bill']['Returns'][number]

/** Demande de radiologie sans facture : urgentes d'abord. Quantité 2 : examen des deux côtés. */
export type ImagingOrderToBill = Omit<Functions['imaging_orders_to_bill']['Returns'][number], 'items' | 'prescriber_name'> & {
  prescriber_name: string | null
  items: (LabOrderToBillItem & { quantity: number })[]
}

/** Document médical payant (ou duplicata) sans facture : l'acte et le numéro, jamais le contenu. */
export type DocumentToBill = Functions['documents_to_bill']['Returns'][number]

/**
 * Facture préparée depuis son dossier : forfait du bloc ou d'accouchement (une ligne), ou demande
 * d'examens (une ligne par examen). Lignes fixes : ni ajout, ni retrait, ni quantité.
 */
export interface ForfaitToBill {
  kind: 'surgery' | 'delivery' | 'lab' | 'imaging' | 'stay' | 'emergency' | 'complement' | 'document' | 'group'
  /** Intervention, accouchement, demande d'examens, séjour, passage aux urgences, document, ou venue (complément). */
  id: string
  number: string
  /** Actes facturés (vide : forfait absent du catalogue). */
  serviceIds: string[]
  /** Séjour : quantité et détail (dates des nuits) de chaque acte, et ce que la facture couvre exactement. */
  quantities?: Record<string, number>
  details?: Record<string, string>
  stay?: StayScope
  /** Urgences : soins notés jusqu'à cette heure. */
  emergencyUntil?: string
  /** Plusieurs prestations sur une seule facture. */
  sources?: BillSource[]
  /** Ce qui reste pour une autre facture. */
  left?: string | null
}

/** Prestation qui peut aller sur une facture groupée, comme la base la nomme (bill_together). */
export type BillSourceKind = 'VISIT' | 'STAY' | 'EMERGENCY' | 'SURGERY' | 'DELIVERY' | 'LAB' | 'IMAGING' | 'SUPPLIES' | 'DOCUMENT'
export interface BillSource {
  kind: BillSourceKind
  id: string
}

/** Consultation à facturer : patient envoyé avant de payer, ou vu sans facture (seen). */
export type VisitToBill = Omit<Functions['visits_to_bill']['Returns'][number], 'visit_type_name' | 'service_id' | 'service_name' | 'unit_price' | 'tax_rate'> & {
  visit_type_name: string | null
  /** Vide : venue sans type, ou acte retiré du catalogue. */
  service_id: string | null
  service_name: string | null
  unit_price: number | null
  tax_rate: number | null
}

/** Accord de la caisse pour encaisser plus tard. own : donné pour cette prestation, sinon pour toute la venue. */
export type DeferredPayment = Functions['deferred_payments']['Returns'][number]

/** Une ligne d'un séjour à encaisser : les nuits d'une catégorie de chambre, ou les soins d'un type. */
export interface StayToBillItem {
  kind: 'NIGHT' | 'CARE'
  room_type?: RoomType
  /** Donné seulement si aucun prix n'est réglé pour ce type. */
  care_type?: CareType | null
  quantity: number
  first_night?: string
  last_night?: string
  /** Toutes les dates (soirs) des nuits de la ligne. */
  nights?: string[]
  /** Vide : aucun prix réglé pour cette catégorie ou ce type. */
  service_id: string | null
  name: string | null
  unit_price: number | null
  insured_price: number | null
  tax_rate: number | null
  service_active: boolean
}

/** Séjour qui a des nuits ou des soins à encaisser. */
export type StayToBill = Omit<Functions['admissions_to_bill']['Returns'][number], 'items' | 'discharged_at'> & {
  discharged_at: string | null
  items: StayToBillItem[]
}

/** Ce que la facture d'un séjour couvre : la base refuse si le total ne correspond plus. */
export interface StayScope {
  lastNight: string
  caresUntil: string
}

/** Une ligne d'un passage aux urgences : la consultation, ou les soins d'un type. */
export interface EmergencyToBillItem extends Omit<StayToBillItem, 'kind' | 'room_type' | 'first_night' | 'last_night' | 'nights'> {
  kind: 'CONSULTATION' | 'CARE'
}
export type EmergencyToBill = Omit<Functions['emergencies_to_bill']['Returns'][number], 'items' | 'departed_at'> & {
  departed_at: string | null
  items: EmergencyToBillItem[]
}
export type EmergencyToCheck = Omit<Functions['emergencies_to_check']['Returns'][number], 'invoices'> & {
  invoices: InvoiceToCheck[] | null
}

/** Séjour dont des nuits ou des soins facturés ne correspondent plus à ce qui a été fait. */
export type StayToCheck = Omit<Functions['stays_to_check']['Returns'][number], 'invoices'> & {
  invoices: InvoiceToCheck[] | null
}
export interface InvoiceToCheck {
  invoice_id: string
  invoice_number: string
  nights: string[]
  error_cares: number
  /** Urgences : le soin noté par erreur est à refaire. */
  redo_pending?: boolean
  /** NONE : aucun paiement ; OPEN : session ouverte (annulation possible) ; CLOSED : clôturée (annulation refusée). */
  session_status: 'NONE' | 'OPEN' | 'CLOSED'
  session_id: string | null
  cashier_name: string | null
  paid_at: string | null
}
