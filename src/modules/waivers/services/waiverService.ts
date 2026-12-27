import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import { toWaiver, WAIVER_SELECT } from '@/modules/cash/services/cashService'
import type { WaiverCase, WaiverReport } from '../types'

type Row = Parameters<typeof toWaiver>[0] & {
  invoice: {
    invoice_number: string
    total_amount: number
    insurer_amount: number
    status: string
    issued_by: string
    patient: { last_name: string; first_name: string; patient_number: string } | null
  } | null
}

async function withBalances(rows: Row[]): Promise<WaiverCase[]> {
  const ids = [...new Set(rows.map((r) => r.invoice_id))]
  const balances = new Map<string, number>()
  if (ids.length > 0) {
    const { data, error } = await getSupabase().from('invoice_balances').select('invoice_id, balance_due').in('invoice_id', ids)
    if (error) throw toServiceError(error)
    for (const b of data) if (b.invoice_id) balances.set(b.invoice_id, b.balance_due ?? 0)
  }
  return rows.map((r) => {
    const { invoice, ...waiver } = r
    return {
      ...toWaiver(waiver),
      invoice_number: invoice?.invoice_number ?? '',
      invoice_total: invoice?.total_amount ?? 0,
      invoice_insurer_amount: invoice?.insurer_amount ?? 0,
      invoice_status: invoice?.status ?? '',
      invoice_issued_by: invoice?.issued_by ?? null,
      balance_due: balances.get(r.invoice_id) ?? 0,
      patient_name: invoice?.patient ? `${invoice.patient.last_name} ${invoice.patient.first_name}` : '',
      patient_number: invoice?.patient?.patient_number ?? null,
    }
  })
}

const CASE_SELECT = `${WAIVER_SELECT},
  invoice:invoices(invoice_number, total_amount, insurer_amount, status, issued_by, patient:patients(last_name, first_name, patient_number))`

/** Demandes en attente, de la plus ancienne à la plus récente (premier arrivé, premier servi). */
export async function listPendingWaivers(): Promise<WaiverCase[]> {
  const { data, error } = await getSupabase()
    .from('invoice_waivers')
    .select(CASE_SELECT)
    .eq('status', 'REQUESTED')
    .order('requested_at')
    .limit(100)
  if (error) throw toServiceError(error)
  return withBalances(data as unknown as Row[])
}

/** Décisions des 30 derniers jours (accordées ou refusées), les plus récentes d'abord. */
export async function listRecentDecisions(): Promise<WaiverCase[]> {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString()
  const { data, error } = await getSupabase()
    .from('invoice_waivers')
    .select(CASE_SELECT)
    .in('status', ['GRANTED', 'REFUSED'])
    .gte('decided_at', since)
    .order('decided_at', { ascending: false })
    .limit(50)
  if (error) throw toServiceError(error)
  return withBalances(data as unknown as Row[])
}

export interface DecisionInput {
  waiverId: string
  grant: boolean
  /** Montant dispensé (accord seulement). */
  amount?: number
  note: string
}

export async function decideWaiver(input: DecisionInput): Promise<void> {
  const { error } = await getSupabase().rpc('decide_invoice_waiver', {
    p_waiver_id: input.waiverId,
    p_grant: input.grant,
    p_amount: input.grant ? input.amount : undefined,
    p_note: input.note,
  })
  if (error) throw toServiceError(error)
}

/** Dispenses accordées pendant un mois (AAAA-MM), pour le directeur et le directeur financier. */
export async function getWaiverReport(facilityId: string, month: string): Promise<WaiverReport> {
  const { data, error } = await getSupabase().rpc('waiver_report', { p_facility_id: facilityId, p_month: `${month}-01` })
  if (error) throw toServiceError(error)
  return data as unknown as WaiverReport
}
