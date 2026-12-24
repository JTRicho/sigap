import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { AttendanceRow, ScheduleRow, ShiftType, TeamMember } from '../types'

export interface Period {
  from: string
  to: string
}

function check(error: Parameters<typeof toServiceError>[0] | null): void {
  if (error) throw toServiceError(error)
}

// ------------------------------------------------------------------ planning

export async function listShiftTypes(): Promise<ShiftType[]> {
  const { data, error } = await getSupabase().from('shift_types').select('*').order('start_time').order('name')
  check(error)
  return data ?? []
}

export async function saveShiftType(input: { id: string | null; code: string; name: string; start: string; end: string; breakMinutes: number; isActive: boolean; updatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('save_shift_type', {
    p_id: input.id as string, p_code: input.code, p_name: input.name, p_start: input.start, p_end: input.end, p_break_minutes: input.breakMinutes, p_is_active: input.isActive,
    p_expected_updated_at: input.updatedAt ?? undefined,
  })
  check(error)
}

export async function getSchedule(input: Period & { facilityId: string }): Promise<ScheduleRow[]> {
  const { data, error } = await getSupabase().rpc('schedule', { p_facility_id: input.facilityId, p_from: input.from, p_to: input.to })
  check(error)
  return data as unknown as ScheduleRow[]
}

export async function planShifts(input: { employeeId: string; shiftTypeId: string; dates: string[] }): Promise<void> {
  const { error } = await getSupabase().rpc('plan_shifts', { p_employee_id: input.employeeId, p_shift_type_id: input.shiftTypeId, p_dates: input.dates })
  check(error)
}

export async function removeShift(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('remove_shift', { p_id: input.id, p_reason: input.reason })
  check(error)
}

export async function copyWeek(input: Period & { facilityId: string }): Promise<{ copied: number; skipped: number }> {
  const { data, error } = await getSupabase().rpc('copy_schedule_week', { p_facility_id: input.facilityId, p_from: input.from, p_to: input.to })
  check(error)
  return data?.[0] ?? { copied: 0, skipped: 0 }
}

// ------------------------------------------------------------------ pointage

export async function listOwnAttendance(input: Period): Promise<AttendanceRow[]> {
  const { data, error } = await getSupabase().rpc('own_attendance', { p_from: input.from, p_to: input.to })
  check(error)
  return data as unknown as AttendanceRow[]
}

export async function listTeamAttendance(input: Period & { facilityId: string }): Promise<AttendanceRow[]> {
  const { data, error } = await getSupabase().rpc('team_attendance', { p_facility_id: input.facilityId, p_from: input.from, p_to: input.to })
  check(error)
  return data as unknown as AttendanceRow[]
}

export async function listTeam(facilityId: string): Promise<TeamMember[]> {
  const { data, error } = await getSupabase().rpc('my_team', { p_facility_id: facilityId })
  check(error)
  return data as TeamMember[]
}

export async function clockIn(forgotDeparture: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('clock_in', { p_forgot_departure: forgotDeparture })
  check(error)
}

export async function clockOut(handedToId: string | null): Promise<void> {
  const { error } = await getSupabase().rpc('clock_out', { p_handed_to_id: handedToId ?? undefined })
  check(error)
}

export async function saveAttendance(input: { employeeId: string; id: string | null; clockedIn: string; clockedOut: string | null; handedToId: string | null; reason: string; updatedAt: string | null }): Promise<void> {
  const { error } = await getSupabase().rpc('save_attendance', {
    p_employee_id: input.employeeId, p_id: input.id as string, p_in: input.clockedIn, p_out: input.clockedOut as string, p_reason: input.reason, p_expected_updated_at: input.updatedAt ?? undefined, p_handed_to_id: input.handedToId ?? undefined,
  })
  check(error)
}

export async function cancelAttendance(input: { id: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_attendance', { p_id: input.id, p_reason: input.reason })
  check(error)
}
