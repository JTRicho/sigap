import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/pharmacyService'
import type { NationalProductSearch } from '../types'

export const pharmacyKeys = {
  all: ['pharmacy'] as const,
  stock: (facilityId: string) => ['pharmacy', 'stock', facilityId] as const,
  product: (productId: string, facilityId: string) => ['pharmacy', 'product', productId, facilityId] as const,
  movements: (batchId: string) => ['pharmacy', 'movements', batchId] as const,
  products: ['pharmacy', 'products'] as const,
  national: (search: NationalProductSearch) => ['pharmacy', 'national', search] as const,
  nationalProduct: (id: string) => ['pharmacy', 'national-product', id] as const,
  nationalImport: ['pharmacy', 'national-import'] as const,
  settings: ['pharmacy', 'settings'] as const,
  suppliers: ['pharmacy', 'suppliers'] as const,
  purchasingSuppliers: ['pharmacy', 'purchasing-suppliers'] as const,
  responsibles: (facilityId: string) => ['pharmacy', 'responsibles', facilityId] as const,
  pharmacists: (facilityId: string) => ['pharmacy', 'pharmacists', facilityId] as const,
  receipts: (facilityId: string, since: string) => ['pharmacy', 'receipts', facilityId, since] as const,
  receipt: (receiptId: string) => ['pharmacy', 'receipt', receiptId] as const,
  facilityBatches: (facilityId: string) => ['pharmacy', 'facility-batches', facilityId] as const,
  availability: (facilityId: string) => ['pharmacy', 'availability', facilityId] as const,
  careServices: (facilityId: string) => ['pharmacy', 'care-services', facilityId] as const,
  requests: (facilityId: string, open: boolean, since: string, mineOnly: string | null) =>
    ['pharmacy', 'requests', facilityId, open, since, mineOnly] as const,
  patientRequests: (patientId: string) => ['pharmacy', 'patient-requests', patientId] as const,
  request: (requestId: string) => ['pharmacy', 'request', requestId] as const,
  receivers: (facilityId: string) => ['pharmacy', 'receivers', facilityId] as const,
  patientItems: (patientId: string, facilityId: string) => ['pharmacy', 'patient-items', patientId, facilityId] as const,
  serviceItems: (serviceId: string) => ['pharmacy', 'service-items', serviceId] as const,
  itemBatches: (itemId: string) => ['pharmacy', 'item-batches', itemId] as const,
  administrations: (patientId: string, facilityId: string) => ['pharmacy', 'administrations', patientId, facilityId] as const,
  inventories: (facilityId: string) => ['pharmacy', 'inventories', facilityId] as const,
  inventory: (inventoryId: string) => ['pharmacy', 'inventory', inventoryId] as const,
}

export function useStock(facilityId: string) {
  return useQuery({
    queryKey: pharmacyKeys.stock(facilityId),
    queryFn: () => service.getStock(facilityId),
    enabled: facilityId !== '',
  })
}

export function useProductStock(productId: string, facilityId: string) {
  return useQuery({
    queryKey: pharmacyKeys.product(productId, facilityId),
    queryFn: () => service.getProductStock(productId, facilityId),
    enabled: productId !== '' && facilityId !== '',
  })
}

export function useBatchMovements(batchId: string | null) {
  return useQuery({
    queryKey: pharmacyKeys.movements(batchId ?? ''),
    queryFn: () => service.listBatchMovements(batchId ?? ''),
    enabled: !!batchId,
  })
}

// Rechargé après succès ET après refus : un « modifié entre-temps » (40001) ou une quantité
// dépassée vient de données périmées, qu'il faut relire avant de réessayer.
function useInvalidate() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: pharmacyKeys.all })
}

/** Une réception change aussi l'avancement des commandes suivies par les achats. */
function useInvalidateReceipts() {
  const queryClient = useQueryClient()
  const invalidate = useInvalidate()
  return () => Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['purchasing'] })])
}

export function useSetBatchStatus() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.setBatchStatus, onSettled: invalidate })
}

export function useRecordStockExit() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.recordStockExit, onSettled: invalidate })
}

export function useProducts() {
  return useQuery({ queryKey: pharmacyKeys.products, queryFn: service.listProducts })
}

export function useExpiryAlertDays() {
  return useQuery({ queryKey: pharmacyKeys.settings, queryFn: service.getExpiryAlertDays })
}

export function useSuppliers(enabled = true) {
  return useQuery({ queryKey: pharmacyKeys.suppliers, queryFn: service.listSuppliers, enabled })
}

export function useResponsibles(facilityId: string) {
  return useQuery({
    queryKey: pharmacyKeys.responsibles(facilityId),
    queryFn: () => service.listResponsibles(facilityId),
    enabled: facilityId !== '',
  })
}

export function usePharmacists(facilityId: string, enabled: boolean) {
  return useQuery({
    queryKey: pharmacyKeys.pharmacists(facilityId),
    queryFn: () => service.listPharmacists(facilityId),
    enabled: enabled && facilityId !== '',
  })
}

export function useSaveProduct() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.saveProduct, onSettled: invalidate })
}

export function useNationalProducts(search: NationalProductSearch) {
  return useQuery({
    queryKey: pharmacyKeys.national(search),
    queryFn: () => service.searchNationalProducts(search),
    placeholderData: keepPreviousData,
  })
}

export function useNationalProduct(id: string | null | undefined) {
  return useQuery({
    queryKey: pharmacyKeys.nationalProduct(id ?? ''),
    queryFn: () => service.getNationalProduct(id ?? ''),
    enabled: !!id,
  })
}

export function useLastNationalImport() {
  return useQuery({ queryKey: pharmacyKeys.nationalImport, queryFn: service.getLastNationalImport })
}

export function useImportNationalProducts() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.importNationalProducts, onSettled: invalidate })
}

export function useSetExpiryAlertDays() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.setExpiryAlertDays, onSettled: invalidate })
}

export function usePurchasingSuppliers(enabled: boolean) {
  return useQuery({ queryKey: pharmacyKeys.purchasingSuppliers, queryFn: service.listPurchasingSuppliers, enabled })
}

export function useAddHealthSupplier() {
  const invalidate = useInvalidate()
  const queryClient = useQueryClient()
  // Les achats lisent la même table de fournisseurs.
  return useMutation({
    mutationFn: service.addHealthSupplier,
    onSettled: () => Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['purchasing', 'suppliers'] })]),
  })
}

export function useSaveSupplier() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.saveSupplier, onSettled: invalidate })
}

// Les achats lisent la même table de fournisseurs : leur liste se relit aussi.
function useSupplierMutation<T>(mutationFn: (input: T) => Promise<unknown>) {
  const invalidate = useInvalidate()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['purchasing', 'suppliers'] })]),
  })
}

export function useApproveSupplier() {
  return useSupplierMutation(service.approveSupplier)
}

export function useDecideSupplier() {
  return useSupplierMutation(service.decideSupplier)
}

export function useSuspendSupplier() {
  return useSupplierMutation(service.suspendSupplier)
}

export function useDesignateResponsible() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.designateResponsible, onSettled: invalidate })
}

export function useEndResponsibility() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.endResponsibility, onSettled: invalidate })
}

export function useReceipts(facilityId: string, since: string) {
  return useQuery({
    queryKey: pharmacyKeys.receipts(facilityId, since),
    queryFn: () => service.listReceipts(facilityId, since),
    enabled: facilityId !== '',
  })
}

export function useReceipt(receiptId: string) {
  return useQuery({
    queryKey: pharmacyKeys.receipt(receiptId),
    queryFn: () => service.getReceipt(receiptId),
    enabled: receiptId !== '',
  })
}

export function useRecordReceipt() {
  const invalidate = useInvalidateReceipts()
  return useMutation({ mutationFn: service.recordReceipt, onSettled: invalidate })
}

/** Livraison d'un bon de commande des achats. */
export function useReceivePharmacyOrder() {
  const invalidate = useInvalidateReceipts()
  return useMutation({
    mutationFn: ({ orderId, ...input }: { orderId: string } & Parameters<typeof service.receiveOrder>[1]) => service.receiveOrder(orderId, input),
    onSettled: invalidate,
  })
}

export function useCancelReceipt() {
  const invalidate = useInvalidateReceipts()
  return useMutation({ mutationFn: service.cancelReceipt, onSettled: invalidate })
}

export function useFacilityBatches(facilityId: string) {
  return useQuery({
    queryKey: pharmacyKeys.facilityBatches(facilityId),
    queryFn: () => service.listFacilityBatches(facilityId),
    enabled: facilityId !== '',
  })
}

export function useAvailability(facilityId: string) {
  return useQuery({ queryKey: pharmacyKeys.availability(facilityId), queryFn: () => service.getAvailability(facilityId), enabled: facilityId !== '' })
}

export function useCareServices(facilityId: string) {
  return useQuery({ queryKey: pharmacyKeys.careServices(facilityId), queryFn: () => service.listCareServices(facilityId), enabled: facilityId !== '' })
}

export function useRequests(facilityId: string, open: boolean, since: string, mineOnly: string | null) {
  return useQuery({
    queryKey: pharmacyKeys.requests(facilityId, open, since, mineOnly),
    queryFn: () => service.listRequests({ facilityId, open, since, mineOnly }),
    enabled: facilityId !== '',
  })
}

export function usePatientRequests(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: pharmacyKeys.patientRequests(patientId),
    queryFn: () => service.listPatientRequests(patientId),
    enabled: enabled && patientId !== '',
  })
}

export function useRequest(requestId: string) {
  return useQuery({ queryKey: pharmacyKeys.request(requestId), queryFn: () => service.getRequest(requestId), enabled: requestId !== '' })
}

export function useSubmitRequest() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.submitRequest, onSettled: invalidate })
}

export function useUpdateRequest() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.updateRequest, onSettled: invalidate })
}

export function useCancelRequest() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.cancelRequest, onSettled: invalidate })
}

export function useReceivers(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: pharmacyKeys.receivers(facilityId), queryFn: () => service.listReceivers(facilityId), enabled: enabled && facilityId !== '' })
}

export function useReviewRequest() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.reviewRequest, onSettled: invalidate })
}

export function useServeRequest() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.serveRequest, onSettled: invalidate })
}

export function useCloseRequest() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.closeRequest, onSettled: invalidate })
}

export function usePatientItems(patientId: string, facilityId: string, enabled: boolean) {
  return useQuery({
    queryKey: pharmacyKeys.patientItems(patientId, facilityId),
    queryFn: () => service.listPatientItems(patientId, facilityId),
    enabled: enabled && patientId !== '' && facilityId !== '',
  })
}

export function useServiceItems(serviceId: string) {
  return useQuery({ queryKey: pharmacyKeys.serviceItems(serviceId), queryFn: () => service.listServiceItems(serviceId), enabled: serviceId !== '' })
}

export function useItemBatches(itemId: string) {
  return useQuery({ queryKey: pharmacyKeys.itemBatches(itemId), queryFn: () => service.listItemBatches(itemId), enabled: itemId !== '' })
}

export function usePatientAdministrations(patientId: string, facilityId: string, enabled: boolean) {
  return useQuery({
    queryKey: pharmacyKeys.administrations(patientId, facilityId),
    queryFn: () => service.listPatientAdministrations(patientId, facilityId),
    enabled: enabled && patientId !== '' && facilityId !== '',
  })
}

/** Une dose notée ici compte aussi dans le plan de soins du patient hospitalisé. */
function useRefreshCarePlan() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: ['hospitalization'] })
}

export function useRecordAdministration() {
  const invalidate = useInvalidate()
  const refreshCarePlan = useRefreshCarePlan()
  return useMutation({ mutationFn: service.recordAdministration, onSettled: () => Promise.all([invalidate(), refreshCarePlan()]) })
}

export function useMarkAdministrationError() {
  const invalidate = useInvalidate()
  const refreshCarePlan = useRefreshCarePlan()
  return useMutation({ mutationFn: service.markAdministrationError, onSettled: () => Promise.all([invalidate(), refreshCarePlan()]) })
}

export function useRecordReturn() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.recordReturn, onSettled: invalidate })
}

export function useInventories(facilityId: string) {
  return useQuery({ queryKey: pharmacyKeys.inventories(facilityId), queryFn: () => service.listInventories(facilityId), enabled: facilityId !== '' })
}

export function useInventory(inventoryId: string) {
  return useQuery({ queryKey: pharmacyKeys.inventory(inventoryId), queryFn: () => service.getInventory(inventoryId), enabled: inventoryId !== '' })
}

export function useStartInventory() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.startInventory, onSettled: invalidate })
}

export function useAddInventoryBatch() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.addInventoryBatch, onSettled: invalidate })
}

export function useRecordInventoryCounts() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.recordInventoryCounts, onSettled: invalidate })
}

export function useSubmitInventory() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.submitInventory, onSettled: invalidate })
}

export function useReviewInventory() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.reviewInventory, onSettled: invalidate })
}

export function useCancelInventory() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.cancelInventory, onSettled: invalidate })
}

/** Un état ou le tableau de bord : clé = nom + paramètres ; rien n'est demandé tant que `enabled` est faux. */
export function useReport<T>(name: string, params: unknown[], fn: () => Promise<T>, enabled = true) {
  // Garder l'affichage précédent pendant le chargement d'une autre période (pas de page vide).
  return useQuery({ queryKey: ['pharmacy', 'report', name, ...params], queryFn: fn, enabled, placeholderData: keepPreviousData })
}
