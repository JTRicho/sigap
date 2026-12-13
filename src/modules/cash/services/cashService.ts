import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  CashRegister,
  CashSession,
  CatalogItem,
  Invoice,
  DraftLine,
  PaymentMethod,
  PaymentResult,
  Receipt,
  SessionPayment,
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
  allocations: { invoice: { id: string; invoice_number: string } | null }[]
}

/** Encaissements d'une session, du plus récent au plus ancien. */
export async function listSessionPayments(sessionId: string): Promise<SessionPayment[]> {
  const { data, error } = await getSupabase()
    .from('payments')
    .select(`id, payment_number, amount, status, paid_at, received_by, cancel_reason,
             canceller:profiles!payments_cancelled_by_fkey(display_name),
             method:payment_methods(name, method_type),
             patient:patients(last_name, first_name),
             allocations:payment_allocations(invoice:invoices(id, invoice_number))`)
    .eq('cash_session_id', sessionId)
    .order('paid_at', { ascending: false })
  if (error) throw toServiceError(error)
  return (data as unknown as PaymentRow[]).map((p) => ({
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
    invoice_id: p.allocations[0]?.invoice?.id ?? null,
    invoice_number: p.allocations[0]?.invoice?.invoice_number ?? null,
  }))
}

/** Actes proposés à la facturation. */
export async function listCatalog(): Promise<CatalogItem[]> {
  const { data, error } = await getSupabase()
    .from('service_catalog')
    .select('*')
    .eq('is_active', true)
    .order('category')
    .order('name')
  if (error) throw toServiceError(error)
  return data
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
  /** Identifiant de la demande : un double envoi rend la même facture. */
  requestId: string
}

export async function createInvoiceAndPay(input: InvoiceAndPayInput): Promise<PaymentResult> {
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
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as PaymentResult
}

type ReceiptRow = Receipt['invoice'] & {
  items: Receipt['items']
  patient: Receipt['patient']
  issuer: { display_name: string } | null
  allocations: { payment: (NonNullable<Receipt['payment']> & { method: { name: string } | null }) | null }[]
}

/** Facture, lignes, patient et paiement pour le reçu (null si introuvable ou non visible). */
export async function getReceipt(invoiceId: string): Promise<Receipt | null> {
  const { data, error } = await getSupabase()
    .from('invoices')
    .select(`*, items:invoice_items(*),
             patient:patients(last_name, first_name, middle_name, patient_number),
             issuer:profiles!invoices_issued_by_fkey(display_name),
             allocations:payment_allocations(payment:payments(*, method:payment_methods(name)))`)
    .eq('id', invoiceId)
    .maybeSingle()
  if (error) throw toServiceError(error)
  if (!data) return null
  const { items, patient, issuer, allocations, ...invoice } = data as unknown as ReceiptRow
  const payment = allocations[0]?.payment ?? null
  return {
    invoice,
    items: [...items].sort((a, b) => a.line_number - b.line_number),
    patient,
    issuedByName: issuer?.display_name ?? null,
    payment: payment ? { ...payment, method_name: payment.method?.name ?? '' } : null,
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
    .select('invoice_number')
    .eq('encounter_id', encounterId)
    .eq('status', 'PAID')
    .limit(1)
    .maybeSingle()
  if (error) throw toServiceError(error)
  return data?.invoice_number ?? null
}
