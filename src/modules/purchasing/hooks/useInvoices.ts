import { useMutation, useQuery } from '@tanstack/react-query'
import * as service from '../services/invoicesService'
import type { InvoiceView } from '../types'
import { useInvalidatePurchasing } from './usePurchasing'

export const invoiceKeys = {
  list: (facilityId: string, view: InvoiceView, since: string) => ['purchasing', 'invoices', facilityId, view, since] as const,
  ofOrder: (orderId: string) => ['purchasing', 'order-invoices', orderId] as const,
  ofSupplier: (facilityId: string, supplierId: string, exceptId: string) => ['purchasing', 'supplier-invoices', facilityId, supplierId, exceptId] as const,
  one: (id: string) => ['purchasing', 'invoice', id] as const,
  invoicing: (orderId: string) => ['purchasing', 'order-invoicing', orderId] as const,
  toInvoice: (facilityId: string) => ['purchasing', 'orders-to-invoice', facilityId] as const,
  balances: (facilityId: string) => ['purchasing', 'balances', facilityId] as const,
}

export function useInvoices(facilityId: string, view: InvoiceView, since: string) {
  // La période compte pour la liste complète et les refus ; « à valider » et « en attente » lisent la même liste.
  const from = view === 'ALL' || view === 'REFUSED' ? since : ''
  const read = view === 'TO_DECIDE' ? 'WAITING' : view
  return useQuery({
    queryKey: invoiceKeys.list(facilityId, read, from), queryFn: () => service.listInvoices({ facilityId, view: read, since: from }), enabled: facilityId !== '',
  })
}

export function useOrderInvoices(orderId: string) {
  return useQuery({ queryKey: invoiceKeys.ofOrder(orderId), queryFn: () => service.listOrderInvoices(orderId) })
}

export function useSupplierInvoices(input: { facilityId: string; supplierId: string; exceptId: string }) {
  return useQuery({ queryKey: invoiceKeys.ofSupplier(input.facilityId, input.supplierId, input.exceptId), queryFn: () => service.listSupplierInvoices(input) })
}

/** `fresh` : relit toujours à l'ouverture (pour ressaisir, on ne part pas d'une copie en mémoire). */
export function useInvoice(id: string, fresh = false) {
  return useQuery({ queryKey: invoiceKeys.one(id), queryFn: () => service.getInvoice(id), enabled: id !== '', refetchOnMount: fresh ? 'always' : true })
}

export function useOrderInvoicing(orderId: string) {
  return useQuery({
    queryKey: invoiceKeys.invoicing(orderId), queryFn: () => service.getOrderInvoicing(orderId), enabled: orderId !== '', refetchOnMount: 'always',
  })
}

export function useOrdersToInvoice(facilityId: string, enabled = true) {
  return useQuery({ queryKey: invoiceKeys.toInvoice(facilityId), queryFn: () => service.listOrdersToInvoice(facilityId), enabled: enabled && facilityId !== '' })
}

export function useBalances(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: invoiceKeys.balances(facilityId), queryFn: () => service.listBalances(facilityId), enabled: enabled && facilityId !== '' })
}

export function useRecordInvoice() {
  return useMutation({ mutationFn: service.recordInvoice, onSettled: useInvalidatePurchasing() })
}

export function useDecideInvoice() {
  return useMutation({ mutationFn: service.decideInvoice, onSettled: useInvalidatePurchasing() })
}

export function useCancelInvoice() {
  return useMutation({ mutationFn: service.cancelInvoice, onSettled: useInvalidatePurchasing() })
}
