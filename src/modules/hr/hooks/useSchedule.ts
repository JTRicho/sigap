import { useQuery } from '@tanstack/react-query'
import * as service from '../services/scheduleService'
import type { Period } from '../services/scheduleService'
import { useAction } from './useHr'

const root = 'hr'

export function useShiftTypes() {
  return useQuery({ queryKey: [root, 'shift-types'], queryFn: service.listShiftTypes })
}
export function useSchedule(facilityId: string, period: Period) {
  return useQuery({ queryKey: [root, 'schedule', facilityId, period], queryFn: () => service.getSchedule({ facilityId, ...period }), enabled: facilityId !== '', refetchOnMount: 'always' })
}
/** Relu chaque minute : un oubli ou une fin d'horaire change l'état sans que rien ne soit saisi. */
export function useOwnAttendance(period: Period) {
  return useQuery({ queryKey: [root, 'own-attendance', period], queryFn: () => service.listOwnAttendance(period), refetchOnMount: 'always', refetchInterval: 60_000 })
}
export function useTeamAttendance(facilityId: string, period: Period) {
  return useQuery({ queryKey: [root, 'team-attendance', facilityId, period], queryFn: () => service.listTeamAttendance({ facilityId, ...period }), enabled: facilityId !== '', refetchOnMount: 'always', refetchInterval: 60_000 })
}
export function useTeam(facilityId: string) {
  return useQuery({ queryKey: [root, 'team', facilityId], queryFn: () => service.listTeam(facilityId), enabled: facilityId !== '' })
}

export const useSaveShiftType = () => useAction(service.saveShiftType)
export const usePlanShifts = () => useAction(service.planShifts)
export const useRemoveShift = () => useAction(service.removeShift)
export const useCopyWeek = () => useAction(service.copyWeek)
export const useClockIn = () => useAction(service.clockIn)
export const useClockOut = () => useAction(service.clockOut)
export const useSaveAttendance = () => useAction(service.saveAttendance)
export const useCancelAttendance = () => useAction(service.cancelAttendance)
