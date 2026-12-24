import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/hrService'

const root = 'hr'

export function useDirectory(facilityId: string) {
  return useQuery({ queryKey: [root, 'directory', facilityId], queryFn: () => service.listDirectory(facilityId), enabled: facilityId !== '' })
}
export function useStaff(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'staff', facilityId], queryFn: () => service.listStaff(facilityId), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function useStaffRow(facilityId: string, employeeId: string) {
  return useQuery({ queryKey: [root, 'staff-row', facilityId, employeeId], queryFn: () => service.getStaffRow({ facilityId, employeeId }), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useProposals(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'proposals', facilityId], queryFn: () => service.listProposals(facilityId), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function useAlerts(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'alerts', facilityId], queryFn: () => service.listAlerts(facilityId), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
export function useAccounts(facilityId: string) {
  return useQuery({ queryKey: [root, 'accounts', facilityId], queryFn: () => service.listAccounts(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useServices(facilityId: string) {
  return useQuery({ queryKey: [root, 'services', facilityId], queryFn: () => service.listServices(facilityId), enabled: facilityId !== '' })
}
export function usePositions() {
  return useQuery({ queryKey: [root, 'positions'], queryFn: service.listPositions })
}
export function useAllowanceTypes() {
  return useQuery({ queryKey: [root, 'allowance-types'], queryFn: service.listAllowanceTypes })
}
export function useEmployee(id: string, enabled = true) {
  return useQuery({ queryKey: [root, 'employee', id], queryFn: () => service.getEmployee(id), enabled, refetchOnMount: 'always' })
}
export function useOwnEmployee(userId: string) {
  return useQuery({ queryKey: [root, 'own', userId], queryFn: () => service.getOwnEmployee(userId), enabled: userId !== '', refetchOnMount: 'always' })
}
export function useHistory(employeeId: string) {
  return useQuery({ queryKey: [root, 'history', employeeId], queryFn: () => service.listHistory(employeeId), refetchOnMount: 'always' })
}
export function useQualifications(employeeId: string) {
  return useQuery({ queryKey: [root, 'qualifications', employeeId], queryFn: () => service.listQualifications(employeeId), refetchOnMount: 'always' })
}
export function useContracts(employeeId: string) {
  return useQuery({ queryKey: [root, 'contracts', employeeId], queryFn: () => service.listContracts(employeeId), refetchOnMount: 'always' })
}

/** Action qui rafraîchit tous les écrans du personnel. */
export function useAction<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({ mutationFn, onSettled: () => client.invalidateQueries({ queryKey: [root] }) })
}

export const useSavePosition = () => useAction(service.savePosition)
export const useSaveAllowanceType = () => useAction(service.saveAllowanceType)
export const useRegisterEmployee = () => useAction(service.registerEmployee)
export const useUpdateEmployee = () => useAction(service.updateEmployee)
export const useCorrectHireDate = () => useAction(service.correctHireDate)
export const useChangeAssignment = () => useAction(service.changeAssignment)
export const useLinkAccount = () => useAction(service.linkAccount)
export const useSaveQualification = () => useAction(service.saveQualification)
export const useRecordDeparture = () => useAction(service.recordDeparture)
export const useCancelDeparture = () => useAction(service.cancelDeparture)
export const useRehire = () => useAction(service.rehireEmployee)
export const useProposeContract = () => useAction(service.proposeContract)
export const useProposeChange = () => useAction(service.proposeChange)
export const useDecideTerm = () => useAction(service.decideTerm)
export const useCancelTerm = () => useAction(service.cancelTerm)
export const useWithdrawTerm = () => useAction(service.withdrawTerm)
