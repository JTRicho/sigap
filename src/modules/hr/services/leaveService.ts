import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Absence, Holiday, Leave, LeaveBalance, LeavePreview, LeaveType, OvertimeRow, OwnOvertime } from '../types'
import type { Period } from './scheduleService'

function check(error: Parameters<typeof toServiceError>[0] | null): void {
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------------ réglages

export async function listLeaveTypes(): Promise<LeaveType[]> {
  const { data, error } = await getSupabase().from('leave_types').select('*').order('name')
  check(error)
  return data as LeaveType[]
}

export async function saveLeaveType(input: { id: string | null; name: string; maxDays: number | null; needsProof: boolean; isActive: boolean; updatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('save_leave_type', {
    p_id: input.id as string, p_name: input.name, p_max_days: input.maxDays as number, p_needs_proof: input.needsProof, p_is_active: input.isActive, p_expected_updated_at: input.updatedAt ?? undefined,
  })
  check(error)
}

export async function listHolidays(input: Period): Promise<Holiday[]> {
  const { data, error } = await getSupabase().from('public_holidays').select('*').gte('holiday_date', input.from).lte('holiday_date', input.to).order('holiday_date')
  check(error)
  return data ?? []
}

export async function saveHoliday(input: { id: string | null; date: string; name: string; isActive: boolean; updatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('save_holiday', { p_id: input.id as string, p_date: input.date, p_name: input.name, p_is_active: input.isActive, p_expected_updated_at: input.updatedAt ?? undefined })
  check(error)
}

export async function prepareHolidays(year: number): Promise<void> {
  const { error } = await getSupabase().rpc('prepare_holidays', { p_year: year })
  check(error)
}

// ------------------------------------------------------------------ congés

export async function listLeaves(input: Period & { facilityId: string; own: boolean }): Promise<Leave[]> {
  const { data, error } = await getSupabase().rpc('leaves', { p_facility_id: input.facilityId, p_from: input.from, p_to: input.to, p_own: input.own })
  check(error)
  return data as unknown as Leave[]
}

export async function previewLeave(input: Period & { employeeId: string | null; typeId: string }): Promise<LeavePreview> {
  const { data, error } = await getSupabase().rpc('leave_preview', { p_employee_id: input.employeeId as string, p_type_id: input.typeId, p_start: input.from, p_end: input.to })
  check(error)
  return (data as unknown as LeavePreview[])[0]
}

export async function requestLeave(input: Period & { employeeId: string | null; typeId: string; note: string }): Promise<void> {
  const { error } = await getSupabase().rpc('request_leave', { p_employee_id: input.employeeId as string, p_type_id: input.typeId, p_start: input.from, p_end: input.to, p_note: input.note })
  check(error)
}

export async function decideLeave(input: { id: string; accept: boolean; note: string; updatedAt: string; confirmBalance: boolean }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_leave', {
    p_id: input.id, p_decision: input.accept ? 'ACCEPT' : 'REFUSE', p_note: input.note, p_expected_updated_at: input.updatedAt, p_confirm_balance: input.confirmBalance,
  })
  check(error)
}

export async function cancelLeave(input: { id: string; reason: string; updatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_leave', { p_id: input.id, p_reason: input.reason, p_expected_updated_at: input.updatedAt })
  check(error)
}

export async function changeLeaveEnd(input: { id: string; end: string; reason: string; updatedAt: string }): Promise<void> {
  const { error } = await getSupabase().rpc('change_leave_end', { p_id: input.id, p_end: input.end, p_reason: input.reason, p_expected_updated_at: input.updatedAt })
  check(error)
}

export async function recordProof(input: { id: string; date: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('record_leave_proof', { p_id: input.id, p_date: input.date as string })
  check(error)
}

export async function listBalances(input: { facilityId: string; own: boolean }): Promise<LeaveBalance[]> {
  const { data, error } = await getSupabase().rpc('leave_balances_today', { p_facility_id: input.facilityId, p_own: input.own })
  check(error)
  return data as unknown as LeaveBalance[]
}

export async function setBalance(input: { employeeId: string; asOf: string; days: number; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('set_leave_balance', { p_employee_id: input.employeeId, p_as_of: input.asOf, p_days: input.days, p_reason: input.reason })
  check(error)
}

export async function listAbsences(input: Period & { facilityId: string }): Promise<Absence[]> {
  const { data, error } = await getSupabase().rpc('absences', { p_facility_id: input.facilityId, p_from: input.from, p_to: input.to })
  check(error)
  return data ?? []
}

// ------------------------------------------------------------------ heures supplémentaires

export async function listOvertime(input: { facilityId: string; monday: string }): Promise<OvertimeRow[]> {
  const { data, error } = await getSupabase().rpc('team_overtime', { p_facility_id: input.facilityId, p_monday: input.monday })
  check(error)
  return data as unknown as OvertimeRow[]
}

export async function decideOvertime(input: { employeeId: string; monday: string; accept: boolean; note: string; minutes: number[]; version: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('decide_overtime', {
    p_employee_id: input.employeeId, p_monday: input.monday, p_decision: input.accept ? 'ACCEPT' : 'REFUSE', p_note: input.note, p_minutes: input.minutes, p_expected_updated_at: input.version ?? undefined,
  })
  check(error)
}

export async function listOwnOvertime(employeeId: string): Promise<OwnOvertime[]> {
  const { data, error } = await getSupabase().from('overtime_weeks').select('*').eq('employee_id', employeeId).order('week_start', { ascending: false }).limit(12)
  check(error)
  return data ?? []
}
