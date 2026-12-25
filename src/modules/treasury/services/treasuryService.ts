import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  CashPayment, CashPayout, DocumentStatus, FundsTransfer, InsurerInvoice, InsurerSettlement, InvoiceToPay, PaymentInput, PaymentView, SettlementInput,
  SupplierPayment, TransferInput, TreasuryAccount,
} from '../types'

/** Nombre de documents lus au plus dans une liste (limite de la base). */
export const LIST_LIMIT = 200
/** Nombre de factures à payer ou à régler lues au plus. */
export const INVOICE_LIMIT = 1000

const UUID = /^[0-9a-f-]{36}$/i
const NOT_FOUND = 'Ce paiement est introuvable, ou vous n’y avez pas accès.'

function opt(value: string): string | undefined {
  const t = value.trim()
  return t === '' ? undefined : t
}

// ------------------------------------------------------------------ comptes et factures

export async function listAccounts(facilityId: string): Promise<TreasuryAccount[]> {
  const { data, error } = await getSupabase().rpc('treasury_accounts', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function listInvoicesToPay(facilityId: string): Promise<InvoiceToPay[]> {
  const { data, error } = await getSupabase().rpc('supplier_invoices_to_pay', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function listInsurers(): Promise<{ id: string; name: string }[]> {
  // Un assureur suspendu peut encore régler ses anciennes factures.
  const { data, error } = await getSupabase().from('insurers').select('id, name').order('name')
  if (error) throw toServiceError(error)
  return data
}

export async function listInsurerInvoices(facilityId: string, insurerId: string): Promise<InsurerInvoice[]> {
  const { data, error } = await getSupabase().rpc('insurer_open_invoices', { p_facility_id: facilityId, p_insurer_id: insurerId })
  if (error) throw toServiceError(error)
  return data
}

// ------------------------------------------------------------------ paiements aux fournisseurs

export async function listPayments(input: { facilityId: string; view?: PaymentView; invoiceId?: string }): Promise<SupplierPayment[]> {
  const { data, error } = await getSupabase().rpc('list_supplier_payments', { p_facility_id: input.facilityId, p_view: input.view, p_invoice_id: input.invoiceId })
  if (error) throw toServiceError(error)
  return data as unknown as SupplierPayment[]
}

export async function getPayment(facilityId: string, id: string): Promise<SupplierPayment> {
  if (!UUID.test(id)) throw new ServiceError(NOT_FOUND, 'P0002')
  const { data, error } = await getSupabase().rpc('list_supplier_payments', { p_facility_id: facilityId, p_payment_id: id })
  if (error) throw toServiceError(error)
  if (data.length === 0) throw new ServiceError(NOT_FOUND, 'P0002')
  return data[0] as unknown as SupplierPayment
}

export async function recordPayment(input: PaymentInput): Promise<string> {
  const { data, error } = await getSupabase().rpc('record_supplier_payment', {
    p_facility_id: input.facilityId, p_supplier_id: input.supplierId, p_method: input.method,
    // Espèces : aucun compte. Les types générés ne disent pas que la base accepte null.
    p_treasury_account_id: input.accountId as string,
    p_reference: input.reference, p_beneficiary: input.beneficiary, p_lines: input.lines, p_notes: opt(input.notes), p_submission_id: input.submissionId,
  })
  if (error) throw toServiceError(error)
  return data.id
}

export async function signPayment(input: { id: string; decision: 'SIGNED' | 'REFUSED'; reason?: string }): Promise<void> {
  const { error } = await getSupabase().rpc('sign_supplier_payment', { p_id: input.id, p_decision: input.decision, p_reason: opt(input.reason ?? '') })
  if (error) throw toServiceError(error)
}

export async function completePayment(input: { id: string; paidOn: string; reference: string; fees: number }): Promise<void> {
  const { error } = await getSupabase().rpc('complete_supplier_payment', { p_id: input.id, p_paid_on: input.paidOn, p_reference: input.reference, p_fees: input.fees })
  if (error) throw toServiceError(error)
}

export async function cancelPayment(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_supplier_payment', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------------ caisse

export async function listCashPayments(facilityId: string): Promise<CashPayment[]> {
  const { data, error } = await getSupabase().rpc('cash_payments_to_make', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function listSessionPayouts(sessionId: string): Promise<CashPayout[]> {
  const { data, error } = await getSupabase().rpc('cash_session_payouts', { p_session_id: sessionId })
  if (error) throw toServiceError(error)
  return data
}

export async function payOutCash(input: { id: string; kind: string; receivedBy: string }): Promise<void> {
  const { error } = await getSupabase().rpc(input.kind === 'STAFF' ? 'pay_out_staff_cash' : 'pay_out_cash', { p_id: input.id, p_received_by: input.receivedBy })
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------------ règlements des assureurs, mouvements de fonds

export async function listSettlements(facilityId: string): Promise<InsurerSettlement[]> {
  const { data, error } = await getSupabase().rpc('list_insurer_settlements', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as InsurerSettlement[]
}

export async function recordSettlement(input: SettlementInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_insurer_settlement', {
    p_facility_id: input.facilityId, p_insurer_id: input.insurerId, p_treasury_account_id: input.accountId, p_received_on: input.receivedOn,
    p_reference: input.reference, p_amount: input.amount, p_lines: input.lines, p_other_amount: input.otherAmount, p_other_note: opt(input.otherNote),
    p_notes: opt(input.notes), p_submission_id: input.submissionId, p_fees: input.fees,
  })
  if (error) throw toServiceError(error)
}

export interface Decision { id: string; decision: Exclude<DocumentStatus, 'TO_CONFIRM'>; reason?: string }

export async function decideSettlement(input: Decision): Promise<void> {
  const { error } = await getSupabase().rpc('decide_insurer_settlement', { p_id: input.id, p_decision: input.decision, p_reason: opt(input.reason ?? '') })
  if (error) throw toServiceError(error)
}

export async function listTransfers(facilityId: string): Promise<FundsTransfer[]> {
  const { data, error } = await getSupabase().rpc('list_funds_transfers', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as FundsTransfer[]
}

export async function recordTransfer(input: TransferInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_funds_transfer', {
    p_facility_id: input.facilityId, p_from_account_id: input.fromId, p_to_account_id: input.toId, p_operation_date: input.date, p_amount: input.amount,
    p_fees: input.fees, p_reference: input.reference, p_notes: opt(input.notes), p_submission_id: input.submissionId,
  })
  if (error) throw toServiceError(error)
}

export async function decideTransfer(input: Decision): Promise<void> {
  const { error } = await getSupabase().rpc('decide_funds_transfer', { p_id: input.id, p_decision: input.decision, p_reason: opt(input.reason ?? '') })
  if (error) throw toServiceError(error)
}
