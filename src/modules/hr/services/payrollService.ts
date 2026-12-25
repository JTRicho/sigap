import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { PayInput, PayInputKind, PayrollRates, PayrollRun, Payslip, PayslipDocument, TaxBracket } from '../types'

function check(error: Parameters<typeof toServiceError>[0] | null): void {
  if (error) throw toServiceError(error)
}

const SLIP = 'id, employee_id, month, payslip_number, data, issues, validated_at'

// ------------------------------------------------------------------ lectures

export async function listPayrolls(facilityId: string): Promise<PayrollRun[]> {
  const { data, error } = await getSupabase().rpc('payroll_list', { p_facility_id: facilityId })
  check(error)
  return data as unknown as PayrollRun[]
}

export async function listRunPayslips(runId: string): Promise<Payslip[]> {
  const { data, error } = await getSupabase().from('payslips').select(SLIP).eq('run_id', runId).order('data->identity->>name')
  check(error)
  return data as unknown as Payslip[]
}

export async function listPayInputs(runId: string): Promise<PayInput[]> {
  const { data, error } = await getSupabase().from('payroll_inputs').select('*').eq('run_id', runId).is('removed_at', null).order('created_at')
  check(error)
  return data as PayInput[]
}

export async function listPayrollGaps(runId: string): Promise<{ employee_id: string; employee_name: string }[]> {
  const { data, error } = await getSupabase().rpc('payroll_gaps', { p_run_id: runId })
  check(error)
  return data ?? []
}

/** Bulletins définitifs d'un agent, du plus récent au plus ancien. */
export async function listEmployeePayslips(employeeId: string): Promise<Payslip[]> {
  const { data, error } = await getSupabase().from('payslips').select(SLIP).eq('employee_id', employeeId).not('validated_at', 'is', null).order('month', { ascending: false }).limit(60)
  check(error)
  return data as unknown as Payslip[]
}

export async function getPayslip(id: string): Promise<PayslipDocument | null> {
  const { data, error } = await getSupabase().from('payslips')
    .select(`${SLIP}, facility:facilities!payslips_facility(name, address, phone), organization:organizations(name, legal_name, tax_id)`).eq('id', id).maybeSingle()
  check(error)
  return data as unknown as PayslipDocument | null
}

export async function listPayrollRates(): Promise<PayrollRates[]> {
  const { data, error } = await getSupabase().from('payroll_rates').select('*').order('effective_month', { ascending: false })
  check(error)
  return data as unknown as PayrollRates[]
}

// ------------------------------------------------------------------ étapes

export async function openPayroll(input: { facilityId: string; month: string }): Promise<string> {
  const { data, error } = await getSupabase().rpc('open_payroll', { p_facility_id: input.facilityId, p_month: input.month })
  check(error)
  return data as string
}

export async function calculatePayroll(runId: string): Promise<void> {
  const { error } = await getSupabase().rpc('calculate_payroll', { p_run_id: runId })
  check(error)
}

export async function cancelPayroll(runId: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_payroll', { p_run_id: runId })
  check(error)
}

export async function submitPayroll(input: { runId: string; confirmed: boolean }): Promise<void> {
  const { error } = await getSupabase().rpc('submit_payroll', { p_run_id: input.runId, p_confirm_warnings: input.confirmed })
  check(error)
}

export async function withdrawPayroll(runId: string): Promise<void> {
  const { error } = await getSupabase().rpc('withdraw_payroll', { p_run_id: runId })
  check(error)
}

/** `netTotal` : le total à payer que l'écran montrait ; la base refuse s'il a changé. */
export async function validatePayroll(input: { runId: string; netTotal: number }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_payroll', { p_run_id: input.runId, p_decision: 'VALIDATE', p_net_total: input.netTotal })
  check(error)
}

export async function returnPayroll(input: { runId: string; note: string }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_payroll', { p_run_id: input.runId, p_decision: 'RETURN', p_note: input.note })
  check(error)
}

export async function addPayInput(input: { runId: string; employeeId: string; kind: PayInputKind; label: string; amount: number }): Promise<void> {
  const { error } = await getSupabase().rpc('add_payroll_input', { p_run_id: input.runId, p_employee_id: input.employeeId, p_kind: input.kind, p_label: input.label, p_amount: input.amount })
  check(error)
}

export async function removePayInput(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('remove_payroll_input', { p_id: id })
  check(error)
}

// ------------------------------------------------------------------ taux

export async function setAccidentRate(input: { month: string; rate: number }): Promise<void> {
  const { error } = await getSupabase().rpc('set_accident_rate', { p_month: input.month, p_rate: input.rate })
  check(error)
}

export interface RateValues {
  cnss_employee: number
  cnss_employer: number
  cnss_family: number
  vps: number
  tv_fee_march: number
  tv_fee_june: number
  tv_fee_above: number
  its_brackets: TaxBracket[]
}

export async function savePayrollRates(input: { month: string; values: RateValues }): Promise<void> {
  const { error } = await getSupabase().rpc('save_payroll_rates', { p_month: input.month, p_values: { ...input.values, its_brackets: input.values.its_brackets.map((b) => ({ ...b })) } })
  check(error)
}
