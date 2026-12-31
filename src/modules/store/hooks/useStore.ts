import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/storeService'
import type { Destination, JournalFilter } from '../types'

const keys = {
  all: ['store'] as const,
  stock: (facilityId: string) => ['store', 'stock', facilityId] as const,
  item: (id: string, facilityId: string) => ['store', 'item', id, facilityId] as const,
  receipts: (facilityId: string, since: string) => ['store', 'receipts', facilityId, since] as const,
  receipt: (id: string) => ['store', 'receipt', id] as const,
  suppliers: (facilityId: string) => ['store', 'suppliers', facilityId] as const,
  deliveries: (facilityId: string) => ['store', 'deliveries', facilityId] as const,
  pharmacyNeeds: (facilityId: string) => ['store', 'pharmacy-needs', facilityId] as const,
  receivedByMe: (...args: string[]) => ['store', 'received-by-me', ...args] as const,
  requests: (...args: (string | boolean | null)[]) => ['store', 'requests', ...args] as const,
  transfers: (facilityId: string) => ['store', 'transfers', facilityId] as const,
  request: (id: string) => ['store', 'request', id] as const,
  availability: (facilityId: string, destination: Destination) => ['store', 'availability', facilityId, destination] as const,
  services: (facilityId: string) => ['store', 'services', facilityId] as const,
  receivers: (facilityId: string) => ['store', 'receivers', facilityId] as const,
}

export function useStock(facilityId: string, enabled = true) {
  return useQuery({ queryKey: keys.stock(facilityId), queryFn: () => service.getStock(facilityId), enabled: enabled && facilityId !== '' })
}

export function useItem(id: string, facilityId: string) {
  return useQuery({ queryKey: keys.item(id, facilityId), queryFn: () => service.getItem(id, facilityId), enabled: id !== '' && facilityId !== '' })
}

export function useReceipts(facilityId: string, since: string) {
  return useQuery({ queryKey: keys.receipts(facilityId, since), queryFn: () => service.listReceipts(facilityId, since), enabled: facilityId !== '' })
}

export function useReceipt(id: string) {
  return useQuery({ queryKey: keys.receipt(id), queryFn: () => service.getReceipt(id) })
}

export function useSuppliers(facilityId: string) {
  return useQuery({ queryKey: keys.suppliers(facilityId), queryFn: () => service.listSuppliers(facilityId), enabled: facilityId !== '' })
}

export function useDeliveries(facilityId: string) {
  return useQuery({ queryKey: keys.deliveries(facilityId), queryFn: () => service.listDeliveries(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}

export function usePharmacyNeeds(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: keys.pharmacyNeeds(facilityId), queryFn: () => service.listPharmacyNeeds(facilityId), enabled: enabled && facilityId !== '' })
}

export function useReceivedByMe(facilityId: string, userId: string, since: string) {
  return useQuery({
    queryKey: keys.receivedByMe(facilityId, userId, since), queryFn: () => service.listReceivedByMe(facilityId, userId, since),
    enabled: facilityId !== '' && userId !== '',
  })
}

export function useRequests(facilityId: string, open: boolean, since: string, mine: string | null = null, pharmacy = false) {
  // La période ne compte que pour les demandes terminées.
  const from = open ? '' : since
  return useQuery({
    queryKey: keys.requests(facilityId, open, from, mine, pharmacy),
    queryFn: () => service.listRequests({ facilityId, open, since: from, mine, pharmacy }),
    enabled: facilityId !== '',
  })
}

export function useTransfers(facilityId: string) {
  return useQuery({ queryKey: keys.transfers(facilityId), queryFn: () => service.listTransfers(facilityId), enabled: facilityId !== '' })
}

export function useRequest(id: string) {
  return useQuery({ queryKey: keys.request(id), queryFn: () => service.getRequest(id) })
}

export function useAvailability(facilityId: string, destination: Destination, enabled = true) {
  return useQuery({
    queryKey: keys.availability(facilityId, destination), queryFn: () => service.getAvailability(facilityId, destination),
    enabled: enabled && facilityId !== '',
  })
}

export function useServices(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: keys.services(facilityId), queryFn: () => service.listServices(facilityId), enabled: enabled && facilityId !== '' })
}

export function useReceivers(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: keys.receivers(facilityId), queryFn: () => service.listReceivers(facilityId), enabled: enabled && facilityId !== '' })
}

export function useMovements(filter: JournalFilter) {
  return useInfiniteQuery({
    queryKey: [...keys.all, 'journal', filter],
    queryFn: ({ pageParam }) => service.listMovements(filter, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.length === service.JOURNAL_PAGE ? all.length * service.JOURNAL_PAGE : undefined),
    enabled: filter.facilityId !== '',
  })
}

export function useReturnable(facilityId: string) {
  return useQuery({ queryKey: [...keys.all, 'returnable', facilityId], queryFn: () => service.listReturnable(facilityId), enabled: facilityId !== '', refetchOnMount: 'always' })
}

/** Rechargé après succès ET après refus : un refus vient souvent de données périmées à l'écran. */
function useInvalidate() {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.all }),
    // Un envoi reçu entre dans le stock de la pharmacie.
    queryClient.invalidateQueries({ queryKey: ['pharmacy'] }),
    // Une livraison fait avancer sa commande.
    queryClient.invalidateQueries({ queryKey: ['purchasing'] }),
  ])
}

export function useSaveItem() {
  return useMutation({ mutationFn: service.saveItem, onSettled: useInvalidate() })
}
export function useRecordExit() {
  return useMutation({ mutationFn: service.recordExit, onSettled: useInvalidate() })
}
export function useRecordReceipt() {
  return useMutation({ mutationFn: service.recordReceipt, onSettled: useInvalidate() })
}
export function useReceiveDelivery() {
  return useMutation({ mutationFn: service.receiveDelivery, onSettled: useInvalidate() })
}
export function useCancelReceipt() {
  return useMutation({ mutationFn: service.cancelReceipt, onSettled: useInvalidate() })
}
export function useSubmitRequest() {
  return useMutation({ mutationFn: service.submitRequest, onSettled: useInvalidate() })
}
export function useEndRequest() {
  return useMutation({ mutationFn: service.endRequest, onSettled: useInvalidate() })
}
export function useServeRequest() {
  return useMutation({ mutationFn: service.serveRequest, onSettled: useInvalidate() })
}
export function useReceiveTransfer() {
  return useMutation({ mutationFn: service.receiveTransfer, onSettled: useInvalidate() })
}
export function useCancelHandover() {
  return useMutation({ mutationFn: service.cancelHandover, onSettled: useInvalidate() })
}
export function useLinkRequestItem() {
  return useMutation({ mutationFn: service.linkRequestItem, onSettled: useInvalidate() })
}
export function useCancelExit() {
  return useMutation({ mutationFn: service.cancelExit, onSettled: useInvalidate() })
}
export function useRecordReturn() {
  return useMutation({ mutationFn: service.recordReturn, onSettled: useInvalidate() })
}
export function useCancelReturn() {
  return useMutation({ mutationFn: service.cancelReturn, onSettled: useInvalidate() })
}
export function useCorrectLot() {
  return useMutation({ mutationFn: service.correctLot, onSettled: useInvalidate() })
}
