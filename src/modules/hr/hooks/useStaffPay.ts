import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/staffPayService'
import { useAction } from './useHr'

const root = 'hr'

/** Un paiement parti ou annulé change aussi la caisse, la trésorerie et la comptabilité. */
function useMoneyAction<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({ mutationFn, onSettled: () => Promise.all([root, 'treasury', 'accounting', 'finance', 'purchasing'].map((key) => client.invalidateQueries({ queryKey: [key] }))) })
}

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
export function useSettledDues(facilityId: string) {
  return useQuery({ queryKey: [root, 'settled-dues', facilityId], queryFn: () => service.listSettledDues(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useStatement(facilityId: string, from: string, to: string) {
  return useQuery({ queryKey: [root, 'statement', facilityId, from, to], queryFn: () => service.getStatement(facilityId, from, to), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useProviderMonths(facilityId: string) {
  return useQuery({ queryKey: [root, 'provider-months', facilityId], queryFn: () => service.listProviderMonths(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useProviderSessions(employeeId: string, month: string) {
  return useQuery({ queryKey: [root, 'provider-sessions', employeeId, month], queryFn: () => service.getProviderSessions(employeeId, month), refetchOnMount: 'always' })
}

export const useSaveEmployerNumber = () => useAction(service.saveEmployerNumber)
export const useRecordProviderInvoice = () => useMoneyAction(service.recordProviderInvoice)
export const useSettleDues = () => useMoneyAction(service.settleDues)
export const useUnsettleDue = () => useMoneyAction(service.unsettleDue)
export const useSaveAdvanceRules = () => useAction(service.saveAdvanceRules)
export const useRequestAdvance = () => useAction(service.requestAdvance)
export const useDecideAdvance = () => useAction(service.decideAdvance)
export const useCancelAdvance = () => useAction(service.cancelAdvance)
export const useRecordStaffPayment = () => useMoneyAction(service.recordStaffPayment)
export const useSignStaffPayment = () => useMoneyAction(service.signStaffPayment)
export const useCompleteStaffPayment = () => useMoneyAction(service.completeStaffPayment)
export const useReturnStaffPaymentLine = () => useMoneyAction(service.returnStaffPaymentLine)
export const useCancelStaffPayment = () => useMoneyAction(service.cancelStaffPayment)
