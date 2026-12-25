import { useQuery } from '@tanstack/react-query'
import * as service from '../services/payrollService'
import { useAction } from './useHr'

const root = 'hr'

export function usePayrolls(facilityId: string, enabled = true) {
  return useQuery({ queryKey: [root, 'payrolls', facilityId], queryFn: () => service.listPayrolls(facilityId), enabled: enabled && facilityId !== '', refetchOnMount: 'always' })
}
/** Un nouvel envoi relit les bulletins : ceux qu'on montre sont ceux qu'on valide. */
export function useRunPayslips(runId: string, submittedAt: string | null) {
  return useQuery({ queryKey: [root, 'run-payslips', runId, submittedAt], queryFn: () => service.listRunPayslips(runId), refetchOnMount: 'always' })
}
export function usePayInputs(runId: string) {
  return useQuery({ queryKey: [root, 'pay-inputs', runId], queryFn: () => service.listPayInputs(runId), refetchOnMount: 'always' })
}
export function usePayrollGaps(runId: string) {
  return useQuery({ queryKey: [root, 'payroll-gaps', runId], queryFn: () => service.listPayrollGaps(runId), refetchOnMount: 'always' })
}
export function useEmployeePayslips(employeeId: string) {
  return useQuery({ queryKey: [root, 'payslips', employeeId], queryFn: () => service.listEmployeePayslips(employeeId), refetchOnMount: 'always' })
}
export function usePayslip(id: string) {
  return useQuery({ queryKey: [root, 'payslip', id], queryFn: () => service.getPayslip(id) })
}
export function usePayrollRates() {
  return useQuery({ queryKey: [root, 'payroll-rates'], queryFn: service.listPayrollRates, refetchOnMount: 'always' })
}

export const useOpenPayroll = () => useAction(service.openPayroll)
export const useCalculatePayroll = () => useAction(service.calculatePayroll)
export const useCancelPayroll = () => useAction(service.cancelPayroll)
export const useSubmitPayroll = () => useAction(service.submitPayroll)
export const useWithdrawPayroll = () => useAction(service.withdrawPayroll)
export const useValidatePayroll = () => useAction(service.validatePayroll)
export const useReturnPayroll = () => useAction(service.returnPayroll)
export const useAddPayInput = () => useAction(service.addPayInput)
export const useRemovePayInput = () => useAction(service.removePayInput)
export const useSetAccidentRate = () => useAction(service.setAccidentRate)
export const useSavePayrollRates = () => useAction(service.savePayrollRates)
