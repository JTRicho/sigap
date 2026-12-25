import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { PaymentMethod } from '@/modules/treasury/types'
import type { AdvanceRoom, AdvanceRules, DueKind, SalaryAdvance, StaffDue, StaffPayment } from '../types'

function check(error: Parameters<typeof toServiceError>[0] | null): void {
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------------ avances

/** Sans établissement : ses propres avances. */
export async function listAdvances(facilityId?: string): Promise<SalaryAdvance[]> {
  const { data, error } = await getSupabase().rpc('list_salary_advances', { p_facility_id: facilityId })
  check(error)
  return data as unknown as SalaryAdvance[]
}

export async function getAdvanceRoom(employeeId: string): Promise<AdvanceRoom> {
  const { data, error } = await getSupabase().rpc('salary_advance_room', { p_employee_id: employeeId }).single()
  check(error)
  return data as AdvanceRoom
}

export async function getAdvanceRules(): Promise<AdvanceRules | null> {
  const { data, error } = await getSupabase().from('salary_advance_rules').select('max_percent, max_months').maybeSingle()
  check(error)
  return data
}

export async function saveAdvanceRules(input: AdvanceRules): Promise<void> {
  const { error } = await getSupabase().rpc('set_salary_advance_rules', { p_max_percent: input.max_percent, p_max_months: input.max_months })
  check(error)
}

export async function requestAdvance(input: { employeeId: string; amount: number; months: number; reason: string; submissionId: string }): Promise<void> {
  const { error } = await getSupabase().rpc('request_salary_advance', {
    p_employee_id: input.employeeId, p_amount: input.amount, p_months: input.months, p_reason: input.reason.trim() || undefined, p_submission_id: input.submissionId,
  })
  check(error)
}

export async function decideAdvance(input: { id: string; accept: boolean; note?: string }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_salary_advance', { p_id: input.id, p_decision: input.accept ? 'APPROVED' : 'REFUSED', p_note: input.note })
  check(error)
}

export async function cancelAdvance(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_salary_advance', { p_id: id })
  check(error)
}

// ------------------------------------------------------------------ paiements

export async function listDues(facilityId: string): Promise<StaffDue[]> {
  const { data, error } = await getSupabase().rpc('staff_to_pay', { p_facility_id: facilityId })
  check(error)
  return data as unknown as StaffDue[]
}

export async function listStaffPayments(facilityId: string): Promise<StaffPayment[]> {
  const { data, error } = await getSupabase().rpc('list_staff_payments', { p_facility_id: facilityId })
  check(error)
  return data as unknown as StaffPayment[]
}

export interface StaffPaymentInput {
  facilityId: string
  kind: DueKind
  targets: string[]
  method: PaymentMethod
  accountId: string | null
  reference: string
  notes: string
  submissionId: string
}

export async function recordStaffPayment(input: StaffPaymentInput): Promise<void> {
  const { error } = await getSupabase().rpc('record_staff_payment', {
    p_facility_id: input.facilityId, p_kind: input.kind, p_targets: input.targets, p_method: input.method,
    // Espèces : aucun compte. Les types générés ne disent pas que la base accepte null.
    p_treasury_account_id: input.accountId as string,
    p_reference: input.reference, p_notes: input.notes.trim() || undefined, p_submission_id: input.submissionId,
  })
  check(error)
}

export async function signStaffPayment(input: { id: string; accept: boolean; reason?: string }): Promise<void> {
  const { error } = await getSupabase().rpc('sign_staff_payment', { p_id: input.id, p_decision: input.accept ? 'SIGNED' : 'REFUSED', p_reason: input.reason })
  check(error)
}

export async function completeStaffPayment(input: { id: string; paidOn: string; reference: string; fees: number }): Promise<void> {
  const { error } = await getSupabase().rpc('complete_staff_payment', { p_id: input.id, p_paid_on: input.paidOn, p_reference: input.reference, p_fees: input.fees })
  check(error)
}

export async function returnStaffPaymentLine(input: { lineId: string; returnedOn: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('return_staff_payment_line', { p_line_id: input.lineId, p_returned_on: input.returnedOn, p_reason: input.reason })
  check(error)
}

export async function cancelStaffPayment(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_staff_payment', { p_id: input.id, p_reason: input.reason })
  check(error)
}
