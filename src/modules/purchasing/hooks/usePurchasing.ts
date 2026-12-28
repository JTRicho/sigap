import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/purchasingService'
import type { PurchaseRequest, RequestView } from '../types'

export const purchasingKeys = {
  all: ['purchasing'] as const,
  requests: (facilityId: string, view: RequestView, since: string, mineOnly: string | null) =>
    ['purchasing', 'requests', facilityId, view, since, mineOnly] as const,
  request: (id: string) => ['purchasing', 'request', id] as const,
  related: (id: string, updatedAt: string, days: number) => ['purchasing', 'related', id, updatedAt, days] as const,
  services: (facilityId: string) => ['purchasing', 'services', facilityId] as const,
  products: ['purchasing', 'products'] as const,
  needs: (facilityId: string) => ['purchasing', 'needs', facilityId] as const,
  storeNeeds: (facilityId: string) => ['purchasing', 'store-needs', facilityId] as const,
  advice: (facilityId: string, pending: boolean, since: string) => ['purchasing', 'advice', facilityId, pending, since] as const,
  lastPrices: (id: string) => ['purchasing', 'last-prices', id] as const,
  settings: ['purchasing', 'settings'] as const,
  suppliers: ['purchasing', 'suppliers'] as const,
}

export function useRequests(facilityId: string, view: RequestView, since: string, mineOnly: string | null = null) {
  // La période ne compte que pour les demandes terminées.
  const from = view === 'ENDED' ? since : ''
  return useQuery({
    queryKey: purchasingKeys.requests(facilityId, view, from, mineOnly),
    queryFn: () => service.listRequests({ facilityId, view, since: from, mineOnly }),
    enabled: facilityId !== '',
  })
}

/** `fresh` : relit toujours à l'ouverture (pour modifier, on ne part pas d'une copie en mémoire). */
export function useRequest(id: string, fresh = false) {
  return useQuery({
    queryKey: purchasingKeys.request(id), queryFn: () => service.getRequest(id), enabled: id !== '',
    refetchOnMount: fresh ? 'always' : true,
  })
}

export function useRelatedRequests(request: PurchaseRequest, days: number) {
  return useQuery({
    queryKey: purchasingKeys.related(request.id, request.updated_at, days),
    queryFn: () => service.listRelatedRequests(request, days),
  })
}

export function useServices(facilityId: string) {
  return useQuery({ queryKey: purchasingKeys.services(facilityId), queryFn: () => service.listServices(facilityId), enabled: facilityId !== '' })
}

export function useHealthProducts(enabled: boolean) {
  return useQuery({ queryKey: purchasingKeys.products, queryFn: service.listHealthProducts, enabled })
}

export function usePurchaseNeeds(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: purchasingKeys.needs(facilityId), queryFn: () => service.listPurchaseNeeds(facilityId), enabled: enabled && facilityId !== '' })
}

export function useStoreNeeds(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: purchasingKeys.storeNeeds(facilityId), queryFn: () => service.listStoreNeeds(facilityId), enabled: enabled && facilityId !== '' })
}

export function useMedicalAdvice(facilityId: string, pending: boolean, since: string) {
  const from = pending ? '' : since
  return useQuery({
    queryKey: purchasingKeys.advice(facilityId, pending, from),
    queryFn: () => service.listMedicalAdvice({ facilityId, pending, since: from }), enabled: facilityId !== '',
  })
}

export function useLastPrices(requestId: string) {
  return useQuery({ queryKey: purchasingKeys.lastPrices(requestId), queryFn: () => service.listLastPrices(requestId) })
}

export function useSettings() {
  return useQuery({ queryKey: purchasingKeys.settings, queryFn: service.getSettings })
}

export function useSuppliers() {
  return useQuery({ queryKey: purchasingKeys.suppliers, queryFn: service.listSuppliers })
}

// Rechargé après succès ET après refus : un refus vient souvent de données périmées à l'écran.
export function useInvalidatePurchasing() {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: purchasingKeys.all }),
    // Même table de fournisseurs que la pharmacie.
    queryClient.invalidateQueries({ queryKey: ['pharmacy', 'suppliers'] }),
  ])
}

export function useSubmitRequest() {
  return useMutation({ mutationFn: service.submitRequest, onSettled: useInvalidatePurchasing() })
}

export function useUpdateRequest() {
  return useMutation({ mutationFn: service.updateRequest, onSettled: useInvalidatePurchasing() })
}

export function useCancelRequest() {
  return useMutation({ mutationFn: service.cancelRequest, onSettled: useInvalidatePurchasing() })
}

export function useCloseRequest() {
  return useMutation({ mutationFn: service.closeRequest, onSettled: useInvalidatePurchasing() })
}

export function usePriceRequest() {
  return useMutation({ mutationFn: service.priceRequest, onSettled: useInvalidatePurchasing() })
}

export function useReturnRequest() {
  return useMutation({ mutationFn: service.returnRequest, onSettled: useInvalidatePurchasing() })
}

export function useAdviseRequest() {
  return useMutation({ mutationFn: service.adviseRequest, onSettled: useInvalidatePurchasing() })
}

export function useDecideRequest() {
  return useMutation({ mutationFn: service.decideRequest, onSettled: useInvalidatePurchasing() })
}

export function useSaveSettings() {
  return useMutation({ mutationFn: service.saveSettings, onSettled: useInvalidatePurchasing() })
}

export function useSaveSupplier() {
  return useMutation({ mutationFn: service.saveSupplier, onSettled: useInvalidatePurchasing() })
}

export function useSetPaymentDays() {
  return useMutation({ mutationFn: service.setPaymentDays, onSettled: useInvalidatePurchasing() })
}
