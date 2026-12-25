import { useQuery } from '@tanstack/react-query'
import * as service from '../services/leaveService'
import type { Period } from '../services/scheduleService'
import { useAction } from './useHr'

const root = 'hr'

export function useLeaveTypes() {
  return useQuery({ queryKey: [root, 'leave-types'], queryFn: service.listLeaveTypes })
}
export function useHolidays(period: Period) {
  return useQuery({ queryKey: [root, 'holidays', period], queryFn: () => service.listHolidays(period) })
}
export function useLeaves(facilityId: string, period: Period, own: boolean) {
  return useQuery({ queryKey: [root, 'leaves', facilityId, period, own], queryFn: () => service.listLeaves({ facilityId, own, ...period }), enabled: facilityId !== '', refetchOnMount: 'always' })
}
/** Durée et solde pendant la saisie ; l'erreur éventuelle est celle que l'envoi donnerait. */
export function useLeavePreview(input: Period & { employeeId: string | null; typeId: string }, enabled: boolean) {
  return useQuery({ queryKey: [root, 'leave-preview', input], queryFn: () => service.previewLeave(input), enabled, retry: false })
}
export function useBalances(facilityId: string, own: boolean) {
  return useQuery({ queryKey: [root, 'balances', facilityId, own], queryFn: () => service.listBalances({ facilityId, own }), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useAbsences(facilityId: string, period: Period) {
  return useQuery({ queryKey: [root, 'absences', facilityId, period], queryFn: () => service.listAbsences({ facilityId, ...period }), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useOvertime(facilityId: string, monday: string) {
  return useQuery({ queryKey: [root, 'overtime', facilityId, monday], queryFn: () => service.listOvertime({ facilityId, monday }), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useOwnOvertime(employeeId: string) {
  return useQuery({ queryKey: [root, 'own-overtime', employeeId], queryFn: () => service.listOwnOvertime(employeeId), refetchOnMount: 'always' })
}

export const useSaveLeaveType = () => useAction(service.saveLeaveType)
export const useSaveHoliday = () => useAction(service.saveHoliday)
export const usePrepareHolidays = () => useAction(service.prepareHolidays)
export const useRequestLeave = () => useAction(service.requestLeave)
export const useDecideLeave = () => useAction(service.decideLeave)
export const useCancelLeave = () => useAction(service.cancelLeave)
export const useChangeLeaveEnd = () => useAction(service.changeLeaveEnd)
export const useRecordProof = () => useAction(service.recordProof)
export const useSetBalance = () => useAction(service.setBalance)
export const useDecideOvertime = () => useAction(service.decideOvertime)
