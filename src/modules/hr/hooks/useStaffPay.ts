import { useQuery } from '@tanstack/react-query'
import * as service from '../services/staffPayService'
import { useAction } from './useHr'

const root = 'hr'

export function useOwnAdvances() {
  return useQuery({ queryKey: [root, 'advances', 'own'], queryFn: () => service.listAdvances(), refetchOnMount: 'always' })
}
export function useAdvances(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'advances', facilityId], queryFn: () => service.listAdvances(facilityId), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function useAdvanceRoom(employeeId: string) {
  return useQuery({ queryKey: [root, 'advance-room', employeeId], queryFn: () => service.getAdvanceRoom(employeeId), enabled: employeeId !== '', refetchOnMount: 'always' })
}
export function useAdvanceRules() {
  return useQuery({ queryKey: [root, 'advance-rules'], queryFn: service.getAdvanceRules, refetchOnMount: 'always' })
}
export function useDues(facilityId: string) {
  return useQuery({ queryKey: [root, 'dues', facilityId], queryFn: () => service.listDues(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useStaffPayments(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'staff-payments', facilityId], queryFn: () => service.listStaffPayments(facilityId), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}

export const useSaveAdvanceRules = () => useAction(service.saveAdvanceRules)
export const useRequestAdvance = () => useAction(service.requestAdvance)
export const useDecideAdvance = () => useAction(service.decideAdvance)
export const useCancelAdvance = () => useAction(service.cancelAdvance)
export const useRecordStaffPayment = () => useAction(service.recordStaffPayment)
export const useSignStaffPayment = () => useAction(service.signStaffPayment)
export const useCompleteStaffPayment = () => useAction(service.completeStaffPayment)
export const useCancelStaffPayment = () => useAction(service.cancelStaffPayment)
