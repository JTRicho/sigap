import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/treasuryService'
import type { PaymentView } from '../types'

const root = 'treasury'

export function useTreasuryAccounts(facilityId: string) {
  return useQuery({ queryKey: [root, 'accounts', facilityId], queryFn: () => service.listAccounts(facilityId), enabled: facilityId !== '' })
}
/** Relu à chaque ouverture : on ne prépare pas un paiement sur une copie en mémoire. */
export function useInvoicesToPay(facilityId: string) {
  return useQuery({ queryKey: [root, 'to-pay', facilityId], queryFn: () => service.listInvoicesToPay(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}
export function useInsurers() {
  return useQuery({ queryKey: [root, 'insurers'], queryFn: service.listInsurers })
}
export function useInsurerInvoices(facilityId: string, insurerId: string) {
  return useQuery({
    queryKey: [root, 'insurer-invoices', facilityId, insurerId], queryFn: () => service.listInsurerInvoices(facilityId, insurerId),
    enabled: facilityId !== '' && insurerId !== '', refetchOnMount: 'always',
  })
}
export function usePayments(facilityId: string, view: PaymentView) {
  return useQuery({ queryKey: [root, 'payments', facilityId, view], queryFn: () => service.listPayments({ facilityId, view }), enabled: facilityId !== '' })
}
export function useInvoicePayments(facilityId: string, invoiceId: string, enabled: boolean) {
  return useQuery({ queryKey: [root, 'invoice-payments', facilityId, invoiceId], queryFn: () => service.listPayments({ facilityId, invoiceId }), enabled: enabled && facilityId !== '' })
}
export function usePayment(facilityId: string, id: string) {
  return useQuery({ queryKey: [root, 'payment', facilityId, id], queryFn: () => service.getPayment(facilityId, id), enabled: facilityId !== '' && id !== '' })
}
export function useSettlements(facilityId: string) {
  return useQuery({ queryKey: [root, 'settlements', facilityId], queryFn: () => service.listSettlements(facilityId), enabled: facilityId !== '' })
}
export function useTransfers(facilityId: string) {
  return useQuery({ queryKey: [root, 'transfers', facilityId], queryFn: () => service.listTransfers(facilityId), enabled: facilityId !== '' })
}
/** Bons à remettre à la caisse (rafraîchis toutes les minutes : le comptable en prépare pendant ce temps). */
export function useCashPayments(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: [root, 'cash-payments', facilityId], queryFn: () => service.listCashPayments(facilityId), enabled: enabled && facilityId !== '', refetchInterval: 60_000 })
}
export function useSessionPayouts(sessionId: string, refetchInterval: number | false = false) {
  return useQuery({ queryKey: [root, 'session-payouts', sessionId], queryFn: () => service.listSessionPayouts(sessionId), enabled: sessionId !== '', refetchInterval })
}

function useAction<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    // Un paiement ou un règlement change aussi ce que montrent les achats, les finances et la comptabilité.
    onSettled: () => Promise.all([root, 'purchasing', 'accounting', 'finance'].map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })
}

export const useRecordPayment = () => useAction(service.recordPayment)
export const useSignPayment = () => useAction(service.signPayment)
export const useCompletePayment = () => useAction(service.completePayment)
export const useCancelPayment = () => useAction(service.cancelPayment)
export const usePayOutCash = () => useAction(service.payOutCash)
export const useRecordSettlement = () => useAction(service.recordSettlement)
export const useDecideSettlement = () => useAction(service.decideSettlement)
export const useRecordTransfer = () => useAction(service.recordTransfer)
export const useDecideTransfer = () => useAction(service.decideTransfer)
