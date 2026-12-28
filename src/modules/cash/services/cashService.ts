import { toServiceError } from '@/core/data/serviceError'
import { readAll } from '@/core/data/readAll'
import { getSupabase } from '@/core/supabase/client'
import type {
  AdvanceReceipt,
  BillSource,
  DeferredPayment,
  VisitToBill,
  BalancePaymentResult,
  InvoiceDue,
  InvoiceInsurer,
  InvoiceItem,
  InvoiceQuote,
  Waiver,
  WaiverReason,
  WaiverRequestResult,
  CashRegister,
  CashSession,
  CatalogItem,
  DeliveryAdvance,
  ForfaitBillResult,
  ForfaitToComplete,
  Refund,
  Invoice,
  DraftLine,
  PaymentMethod,
  PaymentResult,
  Receipt,
  SessionPayment,
  SurgeryToBill,
  DeliveryToBill, DocumentToBill,
  ImagingOrderToBill,
  LabOrderToBill,
  StayScope,
  StayToBill,
  StayToCheck,
  EmergencyToBill,
  VisitBilling,
  VisitComplement,
  EmergencyToCheck,
  RefundToOrder,
} from '../types'

/** Session ouverte de l'utilisateur connecté (au plus une), sinon null. */
export async function getMyOpenSession(userId: string): Promise<CashSession | null> {
  const { data, error } = await getSupabase()
    .from('cash_sessions')
    .select('*')
    .eq('cashier_id', userId)
    .eq('status', 'OPEN')
    .maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

export async function listRegisters(facilityId: string): Promise<CashRegister[]> {
  const { data, error } = await getSupabase()
    .from('cash_registers')
    .select('*')
    .eq('facility_id', facilityId)
    .eq('is_active', true)
    .order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function openSession(registerId: string, openingFloat: number): Promise<CashSession> {
  const { data, error } = await getSupabase().rpc('open_cash_session', {
    p_cash_register_id: registerId,
    p_opening_float: openingFloat,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function closeSession(sessionId: string, countedCash: number, notes: string): Promise<CashSession> {
  const { data, error } = await getSupabase().rpc('close_cash_session', {
    p_session_id: sessionId,
    p_counted_cash: countedCash,
    p_notes: notes.trim() || undefined,
  })
  if (error) throw toServiceError(error)
  return data
}

type PaymentRow = {
  id: string
  payment_number: string
  amount: number
  status: string
  paid_at: string
  received_by: string
  cancel_reason: string | null
  canceller: { display_name: string } | null
  method: { name: string; method_type: string } | null
  patient: { last_name: string; first_name: string } | null
  allocations: { status: string; invoice: { id: string; invoice_number: string; status: string; refunds: { status: string }[] } | null }[]
}

/** Encaissements d'une session, du plus récent au plus ancien. */
export async function listSessionPayments(sessionId: string): Promise<SessionPayment[]> {
  const { data, error } = await getSupabase()
    .from('payments')
    .select(`id, payment_number, amount, status, paid_at, received_by, cancel_reason,
             canceller:profiles!payments_cancelled_by_fkey(display_name),
             method:payment_methods(name, method_type),
             patient:patients(last_name, first_name),
             allocations:payment_allocations(status, invoice:invoices(id, invoice_number, status, refunds(status)))`)
    .eq('cash_session_id', sessionId)
    .order('paid_at', { ascending: false })
  if (error) throw toServiceError(error)
  return (data as unknown as PaymentRow[]).map((p) => {
    // Une avance rendue puis réutilisée : la facture qu'elle paie encore d'abord.
    const invoice = (p.allocations.find((a) => a.status === 'ACTIVE') ?? p.allocations[0])?.invoice ?? null
    return {
    id: p.id,
    payment_number: p.payment_number,
    amount: p.amount,
    status: p.status,
    paid_at: p.paid_at,
    received_by: p.received_by,
    cancel_reason: p.cancel_reason,
    cancelled_by_name: p.canceller?.display_name ?? null,
    method_name: p.method?.name ?? '',
    method_type: p.method?.method_type ?? '',
    patient_name: p.patient ? `${p.patient.last_name} ${p.patient.first_name}` : '',
    invoice_id: invoice?.id ?? null,
    invoice_number: invoice?.invoice_number ?? null,
    invoice_cancelled: invoice?.status === 'CANCELLED',
    refund_ordered: invoice?.refunds.some((r) => r.status === 'ORDERED') ?? false,
    }
  })
}

/** Actes proposés à la facturation (jamais ceux dont le prix reste à fixer). */
export async function listCatalog(): Promise<CatalogItem[]> {
  const data = await readAll((from, to) => getSupabase()
    .from('service_catalog')
    .select('*, delivery_forfaits(delivery_mode), surgical_procedures(id), lab_tests(id), imaging_exams(id), room_night_rates(id), document_services(document_type), visit_types(id)')
    .eq('is_active', true)
    .eq('price_to_set', false)
    .order('category')
    .order('name')
    .order('id')
    .range(from, to))
  // Lien un-à-un (objet ou null) ou un-à-plusieurs (tableau) selon la relation.
  const linked = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined)
  // Forfaits, examens de laboratoire ou d'imagerie, nuits et documents médicaux : facturés seulement depuis leur dossier (jamais ajoutés à la main).
  // Un document qui est aussi un type de venue se facture avec la venue.
  return data.map(({ delivery_forfaits, surgical_procedures, lab_tests, imaging_exams, room_night_rates, document_services, visit_types, ...item }) => ({
    ...item,
    forfait:
      item.category === 'SURGERY' ||
      [delivery_forfaits, surgical_procedures, lab_tests, imaging_exams, room_night_rates].some(linked) ||
      (linked(document_services) && !linked(visit_types)),
  }))
}

export async function listPaymentMethods(): Promise<PaymentMethod[]> {
  const { data, error } = await getSupabase()
    .from('payment_methods')
    .select('*')
    .eq('is_active', true)
    .order('display_order')
  if (error) throw toServiceError(error)
  return data
}

export interface InvoiceAndPayInput {
  patientId: string
  facilityId: string
  encounterId?: string
  /** Ticket du poste de caisse à terminer dans la même opération. */
  ticketId?: string
  lines: DraftLine[]
  paymentMethodId: string
  amountReceived?: number
  reference?: string
  /** Total affiché : la base refuse (40001) si un prix a changé entre-temps. */
  expectedTotal: number
  /** Part du patient affichée : la base refuse (40001) si la carte ou ses taux ont changé entre-temps. */
  expectedPatientAmount: number
  /** Identifiant de la demande : un double envoi rend la même facture. */
  requestId: string
  /** Forfait du bloc : la base facture la ligne du forfait de cette intervention (lines ignorées). */
  surgeryId?: string
  /** Forfait d'accouchement : la base facture le forfait du mode d'accouchement (lines ignorées). */
  deliveryId?: string
  /** Demande d'examens : la base facture un acte par examen demandé (lines ignorées). */
  labOrderId?: string
  /** Demande de radiologie : la base facture ses examens (lines ignorées). */
  imagingOrderId?: string
  /** Document médical payant ou duplicata : la base facture son acte (lines ignorées). */
  documentChargeId?: string
  /** Séjour : la base facture ses nuits et ses soins jusqu'à ces bornes (lines ignorées). */
  stay?: StayScope & { admissionId: string }
  /** Passage aux urgences : la base facture sa consultation et ses soins notés jusqu'à cette heure (lines ignorées). */
  emergency?: { visitId: string; until?: string }
  /** Venue réorientée : la base facture seulement l'écart de prix (lines ignorées). */
  complementEncounterId?: string
  /** Plusieurs prestations du patient : la base recalcule leurs lignes (lines ignorées). */
  sources?: BillSource[]
}

/** Consultations à facturer. */
export async function listVisitsToBill(facilityId: string): Promise<VisitToBill[]> {
  const { data, error } = await getSupabase().rpc('visits_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** Prestations que la caisse a accepté d'encaisser plus tard, pas encore facturées. */
export async function listDeferredPayments(facilityId: string): Promise<DeferredPayment[]> {
  const { data, error } = await getSupabase().rpc('deferred_payments', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** Envoie le patient à la suite sans l'encaisser : termine son passage à la caisse. */
export async function deferVisitPayment(ticketId: string): Promise<void> {
  const { error } = await getSupabase().rpc('defer_visit_payment', { p_ticket_id: ticketId })
  if (error) throw toServiceError(error)
}

/** Laisse faire des examens, ou remettre des articles, à encaisser plus tard. */
export async function deferItemPayment(source: BillSource): Promise<void> {
  const { error } = await getSupabase().rpc('defer_item_payment', { p_kind: source.kind, p_source_id: source.id })
  if (error) throw toServiceError(error)
}

/** Retire l'accord d'encaisser plus tard. */
export async function cancelPaymentDeferral(deferralId: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_payment_deferral', { p_deferral_id: deferralId })
  if (error) throw toServiceError(error)
}

export async function createInvoiceAndPay(input: InvoiceAndPayInput): Promise<PaymentResult> {
  if (input.sources) {
    const { data, error } = await getSupabase().rpc('bill_together', {
      p_patient_id: input.patientId,
      p_facility_id: input.facilityId,
      p_sources: input.sources.map((s) => ({ kind: s.kind, id: s.id })),
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  if (input.complementEncounterId) {
    const { data, error } = await getSupabase().rpc('bill_visit_complement', {
      p_encounter_id: input.complementEncounterId,
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_complete_ticket_id: input.ticketId,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  if (input.emergency) {
    const { data, error } = await getSupabase().rpc('bill_emergency', {
      p_visit_id: input.emergency.visitId,
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
      p_until: input.emergency.until,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  if (input.stay) {
    const { data, error } = await getSupabase().rpc('bill_admission', {
      p_admission_id: input.stay.admissionId,
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
      p_last_night: input.stay.lastNight,
      p_cares_until: input.stay.caresUntil,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  if (input.surgeryId) {
    const { data, error } = await getSupabase().rpc('bill_surgery', {
      p_surgery_id: input.surgeryId,
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  if (input.labOrderId) {
    const { data, error } = await getSupabase().rpc('bill_lab_order', {
      p_order_id: input.labOrderId,
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  if (input.documentChargeId) {
    const { data, error } = await getSupabase().rpc('bill_document', {
      p_charge_id: input.documentChargeId,
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  if (input.imagingOrderId) {
    const { data, error } = await getSupabase().rpc('bill_imaging_order', {
      p_order_id: input.imagingOrderId,
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  if (input.deliveryId) {
    const { data, error } = await getSupabase().rpc('bill_delivery', {
      p_delivery_id: input.deliveryId,
      p_payment_method_id: input.paymentMethodId,
      p_amount_received: input.amountReceived,
      p_reference: input.reference?.trim() || undefined,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as PaymentResult
  }
  const { data, error } = await getSupabase().rpc('create_invoice_and_pay', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_items: input.lines.map((l) => ({ service_id: l.serviceId, quantity: l.quantity })),
    p_payment_method_id: input.paymentMethodId,
    p_encounter_id: input.encounterId,
    p_amount_received: input.amountReceived,
    p_reference: input.reference?.trim() || undefined,
    p_complete_ticket_id: input.ticketId,
    p_expected_total: input.expectedTotal,
    p_expected_patient_amount: input.expectedPatientAmount,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as PaymentResult
}

/** Devis de la caisse : prix (tarif assuré ou non) et parts patient / assureur calculés par la base. */
export async function quoteInvoice(patientId: string, facilityId: string, lines: DraftLine[]): Promise<InvoiceQuote> {
  const { data, error } = await getSupabase().rpc('quote_invoice', {
    p_patient_id: patientId,
    p_facility_id: facilityId,
    p_items: lines.map((l) => ({ service_id: l.serviceId, quantity: l.quantity })),
  })
  if (error) throw toServiceError(error)
  return data as unknown as InvoiceQuote
}

/** Devis du complément d'une venue réorientée : l'écart entre le nouvel acte et ce qui est payé. */
export async function quoteVisitComplement(encounterId: string): Promise<InvoiceQuote> {
  const { data, error } = await getSupabase().rpc('quote_visit_complement', { p_encounter_id: encounterId })
  if (error) throw toServiceError(error)
  return data as unknown as InvoiceQuote
}

/** Acte du type de venue et complément éventuel. */
export async function getVisitBilling(encounterId: string): Promise<VisitBilling> {
  const { data, error } = await getSupabase().rpc('visit_billing', { p_encounter_id: encounterId })
  if (error) throw toServiceError(error)
  return data as unknown as VisitBilling
}

/** Compléments à encaisser dans l'établissement, du plus ancien au plus récent. */
export async function listVisitComplements(facilityId: string): Promise<VisitComplement[]> {
  const { data, error } = await getSupabase().rpc('visit_complements_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** Trop payés du dernier mois : patients réorientés vers une consultation moins chère. */
export async function listVisitOverpayments(facilityId: string): Promise<VisitComplement[]> {
  const { data, error } = await getSupabase().rpc('visit_overpayments', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

const INSURER_SELECT = 'insurer:insurers(code, name), card:patient_insurances(card_number, policy_number, subscriber_name)'
type InsurerEmbed = {
  insurer: { code: string; name: string } | null
  card: { card_number: string; policy_number: string | null; subscriber_name: string | null } | null
}

function toInsurer(row: InsurerEmbed): InvoiceInsurer | null {
  return row.insurer
    ? {
        code: row.insurer.code,
        name: row.insurer.name,
        cardNumber: row.card?.card_number ?? null,
        policyNumber: row.card?.policy_number ?? null,
        subscriberName: row.card?.subscriber_name ?? null,
      }
    : null
}

type ReceiptRow = Receipt['invoice'] & InsurerEmbed & {
  items: Receipt['items']
  patient: Receipt['patient']
  issuer: { display_name: string } | null
  allocations: { amount: number; status: string; payment: (NonNullable<Receipt['payment']> & { method: { name: string; method_type: string } | null; session: { status: string } | null }) | null }[]
  refunds: { refund_number: string; status: string; amount: number; received_by: string | null; paid_at: string | null; method: { name: string } | null }[] | null
  waivers: { status: string; amount: number | null }[]
  nights: { night: string }[] | null
}

/** Facture, lignes, patient et paiement, pour l'imprimer (null si introuvable ou non visible). */
export async function getReceipt(invoiceId: string): Promise<Receipt | null> {
  const { data, error } = await getSupabase()
    .from('invoices')
    .select(`*, items:invoice_items(*),
             patient:patients(last_name, first_name, middle_name, patient_number),
             issuer:profiles!invoices_issued_by_fkey(display_name),
             allocations:payment_allocations(amount, status, payment:payments(*, method:payment_methods(name, method_type), session:cash_sessions(status))),
             refunds(refund_number, status, amount, received_by, paid_at, method:payment_methods(name)),
             waivers:invoice_waivers(status, amount), nights:invoice_nights(night), ${INSURER_SELECT}`)
    .eq('id', invoiceId)
    .maybeSingle()
  if (error) throw toServiceError(error)
  if (!data) return null
  const { items, patient, issuer, allocations, refunds, waivers, nights, insurer, card, ...invoice } = data as unknown as ReceiptRow
  // Le paiement en cours d'abord (un paiement annulé ne cache pas un paiement du reste).
  const payments = allocations.map((a) => a.payment).filter((p) => p !== null)
  const payment = payments.find((p) => p.status === 'COMPLETED') ?? payments[0] ?? null
  const refund = (refunds ?? []).find((r) => r.status !== 'CANCELLED')
  return {
    insurer: toInsurer({ insurer, card }),
    invoice,
    items: [...items].sort((a, b) => a.line_number - b.line_number),
    patient,
    issuedByName: issuer?.display_name ?? null,
    payment: payment ? { ...payment, method_name: payment.method?.name ?? '' } : null,
    payments: allocations
      .flatMap((a) => (a.status === 'ACTIVE' && a.payment
        ? [{ id: a.payment.id, number: a.payment.payment_number, methodName: a.payment.method?.name ?? '', reference: a.payment.reference,
            paidAt: a.payment.paid_at, amount: a.amount, isAdvance: a.payment.advance_delivery_id !== null,
            fullAmount: a.payment.amount, isCash: a.payment.method?.method_type === 'CASH', sessionId: a.payment.cash_session_id, sessionOpen: a.payment.session?.status === 'OPEN' }]
        : []))
      .sort((a, b) => a.paidAt.localeCompare(b.paidAt)),
    refund: refund ? { number: refund.refund_number, status: refund.status as 'ORDERED' | 'PAID', amount: refund.amount, receivedBy: refund.received_by, paidAt: refund.paid_at, methodName: refund.method?.name ?? null } : null,
    waivedAmount: (waivers ?? []).filter((w) => w.status === 'GRANTED').reduce((s, w) => s + (w.amount ?? 0), 0),
    nights: (nights ?? []).map((n) => n.night).sort(),
  }
}

export type PatientInvoice = Pick<
  Invoice,
  'id' | 'invoice_number' | 'issued_at' | 'total_amount' | 'status'
>

/** Dernières factures d'un patient. */
export async function listPatientInvoices(patientId: string, limit = 10): Promise<PatientInvoice[]> {
  const { data, error } = await getSupabase()
    .from('invoices')
    .select('id, invoice_number, issued_at, total_amount, status')
    .eq('patient_id', patientId)
    .order('issued_at', { ascending: false })
    .limit(limit)
  if (error) throw toServiceError(error)
  return data
}

/** Numéro de la facture payée de la venue, ou null si la venue n'est pas encore payée. */
export async function getEncounterPaidInvoice(encounterId: string): Promise<string | null> {
  const { data, error } = await getSupabase()
    .from('invoices')
    .select('invoice_number, invoice_sources!inner(encounter_id)')
    .eq('invoice_sources.encounter_id', encounterId)
    .eq('status', 'PAID')
    .limit(1)
    .maybeSingle()
  if (error) throw toServiceError(error)
  return data?.invoice_number ?? null
}

// -----------------------------------------------------------------------------
// Dispense de paiement
// -----------------------------------------------------------------------------

type WaiverRow = Omit<Waiver, 'requested_by_name' | 'decided_by_name'> & {
  requester: { display_name: string } | null
  decider: { display_name: string } | null
}
export const WAIVER_SELECT = `id, invoice_id, reason_type, request_comment, requested_by, requested_at, status, amount,
  decided_at, decision_note,
  requester:profiles!invoice_waivers_requested_by_fkey(display_name),
  decider:profiles!invoice_waivers_decided_by_fkey(display_name)`

export function toWaiver(row: WaiverRow): Waiver {
  const { requester, decider, ...rest } = row
  return { ...rest, requested_by_name: requester?.display_name ?? null, decided_by_name: decider?.display_name ?? null }
}

/** Facture « à payer » de la venue (dispense en attente ou reste à payer), sinon null. */
export async function getEncounterOpenInvoice(encounterId: string): Promise<string | null> {
  const { data, error } = await getSupabase()
    .from('invoices')
    .select('id, invoice_sources!inner(encounter_id)')
    .eq('invoice_sources.encounter_id', encounterId)
    .eq('status', 'ISSUED')
    .limit(1)
    .maybeSingle()
  if (error) throw toServiceError(error)
  return data?.id ?? null
}

type InvoiceDueRow = Invoice & InsurerEmbed & {
  items: InvoiceItem[]
  patient: Receipt['patient']
  waivers: WaiverRow[]
}

/** Facture, lignes, reste à payer et dispenses (null si introuvable ou non visible). */
export async function getInvoiceDue(invoiceId: string): Promise<InvoiceDue | null> {
  const [invoiceRes, balanceRes] = await Promise.all([
    getSupabase()
      .from('invoices')
      .select(`*, items:invoice_items(*),
               patient:patients(last_name, first_name, middle_name, patient_number, status),
               waivers:invoice_waivers(${WAIVER_SELECT}), ${INSURER_SELECT}`)
      .eq('id', invoiceId)
      .maybeSingle(),
    getSupabase().from('invoice_balances').select('amount_paid, amount_waived, balance_due').eq('invoice_id', invoiceId).maybeSingle(),
  ])
  if (invoiceRes.error) throw toServiceError(invoiceRes.error)
  if (balanceRes.error) throw toServiceError(balanceRes.error)
  if (!invoiceRes.data || !balanceRes.data) return null
  const { items, patient, waivers, insurer, card, ...invoice } = invoiceRes.data as unknown as InvoiceDueRow
  return {
    insurer: toInsurer({ insurer, card }),
    invoice,
    items: [...items].sort((a, b) => a.line_number - b.line_number),
    patient,
    amountPaid: balanceRes.data.amount_paid ?? 0,
    amountWaived: balanceRes.data.amount_waived ?? 0,
    balanceDue: balanceRes.data.balance_due ?? 0,
    waivers: waivers.map(toWaiver).sort((a, b) => b.requested_at.localeCompare(a.requested_at)),
  }
}

export interface WaiverRequestInput {
  patientId: string
  facilityId: string
  encounterId?: string
  lines: DraftLine[]
  reason: WaiverReason
  comment: string
  expectedTotal: number
  /** Part du patient affichée (contrôlée par la base, comme le total). */
  expectedPatientAmount: number
  requestId: string
  /** Forfait du bloc : la base facture la ligne du forfait de cette intervention (lines ignorées). */
  surgeryId?: string
  /** Forfait d'accouchement : la base facture le forfait du mode d'accouchement (lines ignorées). */
  deliveryId?: string
  /** Demande d'examens : la base facture un acte par examen demandé (lines ignorées). */
  labOrderId?: string
  /** Demande de radiologie : la base facture ses examens (lines ignorées). */
  imagingOrderId?: string
  /** Document médical payant ou duplicata : la base facture son acte (lines ignorées). */
  documentChargeId?: string
  /** Séjour : la base facture ses nuits et ses soins jusqu'à ces bornes (lines ignorées). */
  stay?: StayScope & { admissionId: string }
  /** Passage aux urgences : la base facture sa consultation et ses soins notés jusqu'à cette heure (lines ignorées). */
  emergency?: { visitId: string; until?: string }
  /** Venue réorientée : la base facture seulement l'écart de prix (lines ignorées). */
  complementEncounterId?: string
}

export async function requestWaiver(input: WaiverRequestInput): Promise<WaiverRequestResult> {
  if (input.complementEncounterId) {
    const { data, error } = await getSupabase().rpc('request_visit_complement_waiver', {
      p_encounter_id: input.complementEncounterId,
      p_reason_type: input.reason,
      p_comment: input.comment,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as WaiverRequestResult
  }
  if (input.emergency) {
    const { data, error } = await getSupabase().rpc('request_emergency_waiver', {
      p_visit_id: input.emergency.visitId,
      p_reason_type: input.reason,
      p_comment: input.comment,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
      p_until: input.emergency.until,
    })
    if (error) throw toServiceError(error)
    return data as unknown as WaiverRequestResult
  }
  if (input.stay) {
    const { data, error } = await getSupabase().rpc('request_admission_waiver', {
      p_admission_id: input.stay.admissionId,
      p_reason_type: input.reason,
      p_comment: input.comment,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
      p_last_night: input.stay.lastNight,
      p_cares_until: input.stay.caresUntil,
    })
    if (error) throw toServiceError(error)
    return data as unknown as WaiverRequestResult
  }
  if (input.surgeryId) {
    const { data, error } = await getSupabase().rpc('request_surgery_waiver', {
      p_surgery_id: input.surgeryId,
      p_reason_type: input.reason,
      p_comment: input.comment,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as WaiverRequestResult
  }
  if (input.labOrderId) {
    const { data, error } = await getSupabase().rpc('request_lab_order_waiver', {
      p_order_id: input.labOrderId,
      p_reason_type: input.reason,
      p_comment: input.comment,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as WaiverRequestResult
  }
  if (input.documentChargeId) {
    const { data, error } = await getSupabase().rpc('request_document_waiver', {
      p_charge_id: input.documentChargeId,
      p_reason_type: input.reason,
      p_comment: input.comment,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as WaiverRequestResult
  }
  if (input.imagingOrderId) {
    const { data, error } = await getSupabase().rpc('request_imaging_order_waiver', {
      p_order_id: input.imagingOrderId,
      p_reason_type: input.reason,
      p_comment: input.comment,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as WaiverRequestResult
  }
  if (input.deliveryId) {
    const { data, error } = await getSupabase().rpc('request_delivery_waiver', {
      p_delivery_id: input.deliveryId,
      p_reason_type: input.reason,
      p_comment: input.comment,
      p_expected_total: input.expectedTotal,
      p_expected_patient_amount: input.expectedPatientAmount,
      p_request_id: input.requestId,
    })
    if (error) throw toServiceError(error)
    return data as unknown as WaiverRequestResult
  }
  const { data, error } = await getSupabase().rpc('request_invoice_waiver', {
    p_patient_id: input.patientId,
    p_facility_id: input.facilityId,
    p_items: input.lines.map((l) => ({ service_id: l.serviceId, quantity: l.quantity })),
    p_reason_type: input.reason,
    p_comment: input.comment,
    p_encounter_id: input.encounterId,
    p_expected_total: input.expectedTotal,
    p_expected_patient_amount: input.expectedPatientAmount,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as WaiverRequestResult
}

export async function requestWaiverForInvoice(invoiceId: string, reason: WaiverReason, comment: string): Promise<void> {
  const { error } = await getSupabase().rpc('request_waiver_for_invoice', {
    p_invoice_id: invoiceId,
    p_reason_type: reason,
    p_comment: comment,
  })
  if (error) throw toServiceError(error)
}

export async function withdrawWaiver(waiverId: string): Promise<void> {
  const { error } = await getSupabase().rpc('withdraw_invoice_waiver', { p_waiver_id: waiverId })
  if (error) throw toServiceError(error)
}

export interface PayBalanceInput {
  invoiceId: string
  paymentMethodId: string
  amountReceived?: number
  reference?: string
  ticketId?: string
  /** Reste à payer affiché, contrôlé par la base. */
  expectedBalance: number
  /** Forfait payé en plusieurs fois : versement du jour. */
  installment?: number
  /** Un par saisie : après une coupure, le nouvel essai rend le paiement déjà enregistré. */
  requestId: string
}

export async function payInvoiceBalance(input: PayBalanceInput): Promise<BalancePaymentResult> {
  const { data, error } = await getSupabase().rpc('pay_invoice_balance', {
    p_invoice_id: input.invoiceId,
    p_payment_method_id: input.paymentMethodId,
    p_amount_received: input.amountReceived,
    p_reference: input.reference?.trim() || undefined,
    p_complete_ticket_id: input.ticketId,
    p_expected_balance: input.expectedBalance,
    p_installment: input.installment,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as BalancePaymentResult
}

/** Forfaits du bloc à facturer dans l'établissement (interventions programmées non facturées). */
export async function listSurgeriesToBill(facilityId: string): Promise<SurgeryToBill[]> {
  const { data, error } = await getSupabase().rpc('surgeries_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** Forfaits d'accouchement à facturer dans l'établissement (voies basses nées ici, non facturées). */
export async function listDeliveriesToBill(facilityId: string): Promise<DeliveryToBill[]> {
  const { data, error } = await getSupabase().rpc('deliveries_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** Demandes d'examens à encaisser dans l'établissement (urgentes d'abord). */
export async function listLabOrdersToBill(facilityId: string): Promise<LabOrderToBill[]> {
  const { data, error } = await getSupabase().rpc('lab_orders_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as LabOrderToBill[]
}

/** Demandes de radiologie à encaisser dans l'établissement (urgentes d'abord). */
export async function listImagingOrdersToBill(facilityId: string): Promise<ImagingOrderToBill[]> {
  const { data, error } = await getSupabase().rpc('imaging_orders_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as ImagingOrderToBill[]
}

/** Documents médicaux payants et duplicata à encaisser dans l'établissement. */
export async function listDocumentsToBill(facilityId: string): Promise<DocumentToBill[]> {
  const { data, error } = await getSupabase().rpc('documents_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/**
 * Note (ou corrige) le n° de bon de prise en charge d'une facture assurée.
 * Une fois noté, seul un responsable qui valide les factures peut le changer ou l'effacer.
 */
export async function setPriorAuthorization(invoiceId: string, number: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_invoice_prior_authorization', {
    p_invoice_id: invoiceId,
    p_number: number.trim(),
  })
  if (error) throw toServiceError(error)
}

/** Séjours qui ont des nuits ou des soins à encaisser. */
export async function listStaysToBill(facilityId: string): Promise<StayToBill[]> {
  const { data, error } = await getSupabase().rpc('admissions_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as StayToBill[]
}

/** Séjours dont la facture ne correspond plus. */
export async function listStaysToCheck(facilityId: string): Promise<StayToCheck[]> {
  const { data, error } = await getSupabase().rpc('stays_to_check', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as StayToCheck[]
}

/** Passages aux urgences à encaisser. */
export async function listEmergenciesToBill(facilityId: string): Promise<EmergencyToBill[]> {
  const { data, error } = await getSupabase().rpc('emergencies_to_bill', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as EmergencyToBill[]
}

/** Passages aux urgences dont un soin facturé a été signalé en erreur. */
export async function listEmergenciesToCheck(facilityId: string): Promise<EmergencyToCheck[]> {
  const { data, error } = await getSupabase().rpc('emergencies_to_check', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as EmergencyToCheck[]
}

export async function cancelUnpaidInvoice(invoiceId: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_invoice', { p_invoice_id: invoiceId, p_reason: reason })
  if (error) throw toServiceError(error)
}

// -----------------------------------------------------------------------------
// Forfait payé en plusieurs fois et avances
// -----------------------------------------------------------------------------

/** Avance déjà versée, à déduire du forfait. */
export async function getForfaitAdvance(kind: 'surgery' | 'delivery', id: string): Promise<number> {
  const { data, error } = await getSupabase().rpc('forfait_advance', kind === 'surgery' ? { p_surgery_id: id } : { p_delivery_id: id })
  if (error) throw toServiceError(error)
  return data
}

export interface BillForfaitInput {
  kind: 'surgery' | 'delivery'
  id: string
  expectedTotal: number
  expectedPatientAmount: number
  expectedAdvance: number
  requestId: string
  paymentMethodId?: string
  /** Versement du jour (0 : l'avance suffit pour aujourd'hui). */
  installment: number
  amountReceived?: number
  reference?: string
}

export async function billForfait(input: BillForfaitInput): Promise<ForfaitBillResult> {
  // Les deux identifiants sont attendus par la base : l'un des deux est vide.
  const target = { p_surgery_id: input.kind === 'surgery' ? input.id : null, p_delivery_id: input.kind === 'delivery' ? input.id : null } as unknown as { p_surgery_id: string; p_delivery_id: string }
  const { data, error } = await getSupabase().rpc('bill_forfait', {
    ...target,
    p_expected_total: input.expectedTotal,
    p_expected_patient_amount: input.expectedPatientAmount,
    p_expected_advance: input.expectedAdvance,
    p_request_id: input.requestId,
    p_payment_method_id: input.installment > 0 ? input.paymentMethodId : undefined,
    p_installment: input.installment > 0 ? input.installment : undefined,
    p_amount_received: input.amountReceived,
    p_reference: input.reference?.trim() || undefined,
  })
  if (error) throw toServiceError(error)
  return data as unknown as ForfaitBillResult
}

export async function listForfaitsToComplete(facilityId: string): Promise<ForfaitToComplete[]> {
  const { data, error } = await getSupabase().rpc('forfaits_to_complete', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function listDeliveryAdvances(facilityId: string): Promise<DeliveryAdvance[]> {
  const { data, error } = await getSupabase().rpc('delivery_advances', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as DeliveryAdvance[]
}

export interface TakeAdvanceInput {
  deliveryId: string
  paymentMethodId: string
  amount: number
  /** Avance déjà versée affichée : un envoi répété n'encaisse pas deux fois. */
  expectedPaid: number
  amountReceived?: number
  reference?: string
  /** Un par saisie, comme pour un versement. */
  requestId: string
}

export async function takeDeliveryAdvance(input: TakeAdvanceInput): Promise<{ id: string; payment_number: string }> {
  const { data, error } = await getSupabase().rpc('take_delivery_advance', {
    p_delivery_id: input.deliveryId,
    p_payment_method_id: input.paymentMethodId,
    p_amount: input.amount,
    p_expected_paid: input.expectedPaid,
    p_amount_received: input.amountReceived,
    p_reference: input.reference?.trim() || undefined,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as { id: string; payment_number: string }
}

/** Avance de maternité, pour son reçu (null si introuvable ou non visible). */
export async function getAdvance(paymentId: string): Promise<AdvanceReceipt | null> {
  const { data, error } = await getSupabase()
    .from('payments')
    .select(`payment_number, status, amount, amount_received, change_given, reference, paid_at,
             method:payment_methods(name), patient:patients(last_name, first_name, middle_name, patient_number),
             receiver:profiles!payments_received_by_fkey(display_name)`)
    .eq('id', paymentId)
    .not('advance_delivery_id', 'is', null)
    .maybeSingle()
  if (error) throw toServiceError(error)
  if (!data) return null
  const row = data as unknown as {
    payment_number: string; status: string; amount: number; amount_received: number | null; change_given: number | null; reference: string | null; paid_at: string
    method: { name: string } | null; patient: AdvanceReceipt['patient']; receiver: { display_name: string } | null
  }
  return {
    number: row.payment_number, status: row.status, amount: row.amount, amountReceived: row.amount_received, changeGiven: row.change_given,
    methodName: row.method?.name ?? '', reference: row.reference, paidAt: row.paid_at,
    patient: row.patient, receivedByName: row.receiver?.display_name ?? '',
  }
}

/** Forfaits payés d'une intervention annulée, que le directeur financier doit faire rembourser. */
export async function listRefundsToOrder(facilityId: string): Promise<RefundToOrder[]> {
  const { data, error } = await getSupabase().rpc('refunds_to_order', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

/** La patiente est décédée pendant son admission en maternité. */
export async function isMaternalDeath(patientId: string): Promise<boolean> {
  const { data, error } = await getSupabase().rpc('is_maternal_death', { p_patient_id: patientId })
  if (error) throw toServiceError(error)
  return data
}

// -----------------------------------------------------------------------------
// Remboursements : ordonnés par le directeur financier, rendus par un caissier à caisse ouverte
// -----------------------------------------------------------------------------

export async function listRefunds(facilityId: string, pendingOnly: boolean): Promise<Refund[]> {
  const { data, error } = await getSupabase().rpc('list_refunds', { p_facility_id: facilityId, p_pending_only: pendingOnly })
  if (error) throw toServiceError(error)
  return data as unknown as Refund[]
}

/** Facture payée, ou avance qui n'a pas servi. */
export async function orderRefund(target: { invoiceId: string } | { advanceId: string }, reason: string): Promise<{ refund_number: string; amount: number }> {
  const { data, error } = 'invoiceId' in target
    ? await getSupabase().rpc('order_refund', { p_invoice_id: target.invoiceId, p_reason: reason })
    : await getSupabase().rpc('order_advance_refund', { p_payment_id: target.advanceId, p_reason: reason })
  if (error) throw toServiceError(error)
  return data as unknown as { refund_number: string; amount: number }
}

export async function cancelRefund(refundId: string, reason: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_refund', { p_refund_id: refundId, p_reason: reason })
  if (error) throw toServiceError(error)
}

export interface PayRefundInput {
  refundId: string
  paymentMethodId: string
  receivedBy: string
  reference?: string
}

export async function payRefund(input: PayRefundInput): Promise<void> {
  const { error } = await getSupabase().rpc('pay_refund', {
    p_refund_id: input.refundId,
    p_payment_method_id: input.paymentMethodId,
    p_received_by: input.receivedBy,
    p_reference: input.reference?.trim() || undefined,
  })
  if (error) throw toServiceError(error)
}

/** Ce qu'un patient doit encore sur ses factures déjà établies. */
export async function getPatientDue(patientId: string): Promise<number> {
  const { data, error } = await getSupabase().from('invoices').select('id').eq('patient_id', patientId).eq('status', 'ISSUED')
  if (error) throw toServiceError(error)
  if (data.length === 0) return 0
  const balances = await getSupabase().from('invoice_balances').select('balance_due').in('invoice_id', data.map((i) => i.id))
  if (balances.error) throw toServiceError(balances.error)
  return balances.data.reduce((s, b) => s + (b.balance_due ?? 0), 0)
}
