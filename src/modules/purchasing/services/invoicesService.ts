import { ServiceError, toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Json } from '@/core/supabase/database.types'
import type {
  Capacity, InvoiceDetail, InvoiceIssue, InvoiceRow, InvoiceView, ItemInvoicing, OrderToInvoice, RecordInvoiceInput, SupplierBalance, SupplierInvoice,
} from '../types'
import { toError } from './purchasingService'

/** Nombre de factures lues au plus dans une liste. */
export const INVOICES_LIMIT = 200

const UUID = /^[0-9a-f-]{36}$/i
const NOT_FOUND = 'Cette facture est introuvable, ou vous n’y avez pas accès.'

/** Texte vide → absent. */
function opt(value: string): string | undefined {
  const t = value.trim()
  return t === '' ? undefined : t
}

const INVOICE_SELECT = '*, '
  + 'recorder:profiles!supplier_invoices_recorded_by_fkey(display_name), '
  + 'finance:profiles!supplier_invoices_finance_by_fkey(display_name), '
  + 'direction:profiles!supplier_invoices_direction_by_fkey(display_name), '
  + 'ender:profiles!supplier_invoices_ended_by_fkey(display_name), '
  + 'order:purchase_orders!supplier_invoices_order(order_number), '
  // Lisible seulement par qui voit ce que gagne le personnel.
  + 'provider:provider_invoices!provider_invoices_invoice(employee_id, month)'

type Named = { display_name: string } | null
type InvoiceJoin = InvoiceRow & { recorder: Named; finance: Named; direction: Named; ender: Named; order: { order_number: string } | null; provider: { employee_id: string; month: string }[] | null }

/** Complète les factures par ce que seule la base sait dire (accords attendus, écarts). */
async function toInvoices(rows: InvoiceJoin[]): Promise<SupplierInvoice[]> {
  if (rows.length === 0) return []
  const ids = { p_invoice_ids: rows.map((i) => i.id) }
  const [{ data, error }, payments] = await Promise.all([getSupabase().rpc('supplier_invoice_follow_up', ids), getSupabase().rpc('supplier_invoice_payments', ids)])
  if (error) throw toServiceError(error)
  if (payments.error) throw toServiceError(payments.error)
  const paid = new Map(payments.data.map((p) => [p.invoice_id, p]))
  const follow = new Map(data.map((f) => [f.invoice_id, f]))
  return rows.map(({ recorder, finance, direction, ender, order, provider, ...i }) => {
    const f = follow.get(i.id)
    // Sans le contrôle de la base, une facture paraîtrait conforme.
    if (!f) throw new ServiceError('Le contrôle des factures n’a pas pu être lu. Rechargez la page.')
    return {
      ...i,
      recorded_by_name: recorder?.display_name ?? null,
      finance_by_name: finance?.display_name ?? null,
      direction_by_name: direction?.display_name ?? null,
      ended_by_name: ender?.display_name ?? null,
      order_number: order?.order_number ?? null,
      provider: provider?.[0] ?? null,
      missing: f.missing as Capacity[],
      can_decide: f.can_decide,
      issues: f.issues as unknown as InvoiceIssue[],
      pharmacy_receipt: f.pharmacy_receipt ?? null,
      replaces: f.replaces ?? null,
      replaced: f.replaced,
      paid_amount: paid.get(i.id)?.paid_amount ?? 0,
      in_progress_amount: paid.get(i.id)?.in_progress_amount ?? 0,
    }
  })
}

export async function listInvoices(input: { facilityId: string; view: InvoiceView; since: string }): Promise<SupplierInvoice[]> {
  if (input.view === 'DUE') {
    const { data, error } = await getSupabase().rpc('unpaid_supplier_invoices', { p_facility_id: input.facilityId })
      .select(INVOICE_SELECT).order('due_date').order('recorded_at').limit(INVOICES_LIMIT)
    if (error) throw toServiceError(error)
    return toInvoices(data as unknown as InvoiceJoin[])
  }
  let query = getSupabase().from('supplier_invoices').select(INVOICE_SELECT).eq('facility_id', input.facilityId)
  if (input.view === 'ALL') query = query.gte('invoice_date', input.since).order('invoice_date', { ascending: false })
  else if (input.view === 'REFUSED') query = query.eq('status', 'REFUSED').gte('ended_at', input.since).order('ended_at', { ascending: false })
  else query = query.eq('status', 'TO_APPROVE').order('due_date')
  const { data, error } = await query.order('recorded_at').limit(INVOICES_LIMIT)
  if (error) throw toServiceError(error)
  return toInvoices(data as unknown as InvoiceJoin[])
}

/** Dernières factures de ce fournisseur, sauf celle qu'on regarde. */
export async function listSupplierInvoices(input: { facilityId: string; supplierId: string; exceptId: string }): Promise<SupplierInvoice[]> {
  const { data, error } = await getSupabase().from('supplier_invoices').select(INVOICE_SELECT)
    .eq('facility_id', input.facilityId).eq('supplier_id', input.supplierId).neq('id', input.exceptId)
    .order('invoice_date', { ascending: false }).order('recorded_at', { ascending: false }).limit(5)
  if (error) throw toServiceError(error)
  return toInvoices(data as unknown as InvoiceJoin[])
}

/** Factures d'une commande, annulées comprises. */
export async function listOrderInvoices(orderId: string): Promise<SupplierInvoice[]> {
  const { data, error } = await getSupabase().from('supplier_invoices').select(INVOICE_SELECT).eq('purchase_order_id', orderId).order('recorded_at')
  if (error) throw toServiceError(error)
  return toInvoices(data as unknown as InvoiceJoin[])
}

export async function getInvoice(id: string): Promise<InvoiceDetail> {
  if (!UUID.test(id)) throw new ServiceError(NOT_FOUND, 'P0002')
  const db = getSupabase()
  const [found, items] = await Promise.all([
    db.from('supplier_invoices').select(INVOICE_SELECT).eq('id', id).maybeSingle(),
    db.from('supplier_invoice_items').select('*').eq('supplier_invoice_id', id).order('line_number'),
  ])
  const failed = found.error ?? items.error
  if (failed) throw toServiceError(failed)
  if (!found.data) throw new ServiceError(NOT_FOUND, 'P0002')
  const [invoice] = await toInvoices([found.data as unknown as InvoiceJoin])
  return { invoice, items: items.data ?? [] }
}

export async function getOrderInvoicing(orderId: string): Promise<ItemInvoicing[]> {
  const { data, error } = await getSupabase().rpc('purchase_order_invoicing', { p_order_id: orderId })
  if (error) throw toServiceError(error)
  return data
}

export async function listOrdersToInvoice(facilityId: string): Promise<OrderToInvoice[]> {
  const { data, error } = await getSupabase().rpc('purchase_orders_to_invoice', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function listBalances(facilityId: string): Promise<SupplierBalance[]> {
  const { data, error } = await getSupabase().rpc('supplier_balances', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data
}

export async function recordInvoice(input: RecordInvoiceInput): Promise<InvoiceRow> {
  const { data, error } = await getSupabase().rpc('record_supplier_invoice', {
    p_facility_id: input.facilityId,
    p_supplier_id: input.supplierId,
    p_supplier_reference: input.reference,
    p_invoice_date: input.invoiceDate,
    p_lines: input.lines.map((l) => ({
      order_item_id: l.orderItemId, description: l.description, quantity: l.quantity, unit_price: l.unitPrice, tax_rate: l.taxRate,
    })),
    p_total_amount: input.total,
    p_purchase_order_id: input.orderId ?? undefined,
    p_due_date: input.dueDate,
    p_delivery_fee: input.deliveryFee,
    p_aib_amount: input.aib,
    p_subject: opt(input.subject),
    p_notes: opt(input.notes),
    p_deduction: input.deduction,
    p_prices_include_tax: input.pricesIncludeTax,
    p_replaces_id: input.replacesId ?? undefined,
    p_submission_id: input.submissionId,
  })
  if (error) throw toError(error)
  return data
}

export async function decideInvoice(input: {
  id: string
  decision: 'APPROVED' | 'REFUSED'
  reason: string
  expectedUpdatedAt: string
  /** Écarts lus à l'écran : s'ils ont changé, la base demande de relire. */
  expectedIssues: InvoiceIssue[]
}): Promise<InvoiceRow> {
  const { data, error } = await getSupabase().rpc('decide_supplier_invoice', {
    p_id: input.id, p_decision: input.decision, p_reason: input.reason, p_expected_updated_at: input.expectedUpdatedAt,
    p_expected_issues: input.expectedIssues as unknown as Json,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function cancelInvoice(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_supplier_invoice', { p_id: input.id, p_reason: input.reason })
  if (error) throw toServiceError(error)
}
