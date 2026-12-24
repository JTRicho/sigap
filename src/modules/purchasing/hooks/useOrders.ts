import { useMutation, useQuery } from '@tanstack/react-query'
import * as service from '../services/ordersService'
import type { OrderView, PurchaseKind } from '../types'
import { useInvalidatePurchasing } from './usePurchasing'

export const orderKeys = {
  quotes: (requestId: string) => ['purchasing', 'quotes', requestId] as const,
  budget: (requestId: string) => ['purchasing', 'budget', requestId] as const,
  orders: (facilityId: string, view: OrderView, since: string) => ['purchasing', 'orders', facilityId, view, since] as const,
  open: (facilityId: string, kind: PurchaseKind) => ['purchasing', 'open-orders', facilityId, kind] as const,
  requestOrders: (requestId: string) => ['purchasing', 'request-orders', requestId] as const,
  order: (id: string) => ['purchasing', 'order', id] as const,
  deliveries: (facilityId: string) => ['purchasing', 'deliveries', facilityId] as const,
  receipts: (facilityId: string, since: string) => ['purchasing', 'receipts', facilityId, since] as const,
}

export function useQuotes(requestId: string, enabled = true) {
  return useQuery({ queryKey: orderKeys.quotes(requestId), queryFn: () => service.listQuotes(requestId), enabled })
}

export function useBudget(requestId: string) {
  return useQuery({ queryKey: orderKeys.budget(requestId), queryFn: () => service.getBudget(requestId) })
}

export function useOrders(facilityId: string, view: OrderView, since: string) {
  // La période ne compte que pour la liste complète.
  const from = view === 'ALL' ? since : ''
  return useQuery({
    queryKey: orderKeys.orders(facilityId, view, from),
    queryFn: () => service.listOrders({ facilityId, view, since: from }),
    enabled: facilityId !== '',
  })
}

/** Commandes d'une nature d'achat encore attendues (la pharmacie : produits de santé). */
export function useOpenOrders(facilityId: string, kind: PurchaseKind, enabled = true) {
  return useQuery({
    queryKey: orderKeys.open(facilityId, kind), queryFn: () => service.listOpenOrders(facilityId, kind), enabled: enabled && facilityId !== '',
  })
}

export function useRequestOrders(requestId: string) {
  return useQuery({ queryKey: orderKeys.requestOrders(requestId), queryFn: () => service.listRequestOrders(requestId) })
}

/** `fresh` : relit toujours à l'ouverture (pour recevoir ou imprimer, on ne part pas d'une copie en mémoire). */
export function useOrder(id: string, fresh = false) {
  return useQuery({
    queryKey: orderKeys.order(id), queryFn: () => service.getOrder(id), enabled: id !== '', refetchOnMount: fresh ? 'always' : true,
  })
}

export function useDeliveries(facilityId: string) {
  return useQuery({
    queryKey: orderKeys.deliveries(facilityId), queryFn: () => service.listDeliveries(facilityId), enabled: facilityId !== '', refetchOnMount: 'always',
  })
}

export function useRecentReceipts(facilityId: string, since: string) {
  return useQuery({
    queryKey: orderKeys.receipts(facilityId, since), queryFn: () => service.listRecentReceipts(facilityId, since), enabled: facilityId !== '',
  })
}

export function useRecordQuote() {
  return useMutation({ mutationFn: service.recordQuote, onSettled: useInvalidatePurchasing() })
}

export function useWithdrawQuote() {
  return useMutation({ mutationFn: service.withdrawQuote, onSettled: useInvalidatePurchasing() })
}

export function useCreateOrder() {
  return useMutation({ mutationFn: service.createOrder, onSettled: useInvalidatePurchasing() })
}

export function useDecideOrder() {
  return useMutation({ mutationFn: service.decideOrder, onSettled: useInvalidatePurchasing() })
}

export function useEndOrder() {
  return useMutation({ mutationFn: service.endOrder, onSettled: useInvalidatePurchasing() })
}

export function useReopenOrder() {
  return useMutation({ mutationFn: service.reopenOrder, onSettled: useInvalidatePurchasing() })
}

export function useReceiveOrder() {
  return useMutation({ mutationFn: service.receiveOrder, onSettled: useInvalidatePurchasing() })
}

export function useCancelPurchaseReceipt() {
  return useMutation({ mutationFn: service.cancelReceipt, onSettled: useInvalidatePurchasing() })
}
