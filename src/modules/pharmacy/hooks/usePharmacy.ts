import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/pharmacyService'

export const pharmacyKeys = {
  all: ['pharmacy'] as const,
  stock: (facilityId: string) => ['pharmacy', 'stock', facilityId] as const,
  product: (productId: string, facilityId: string) => ['pharmacy', 'product', productId, facilityId] as const,
  movements: (batchId: string) => ['pharmacy', 'movements', batchId] as const,
  products: ['pharmacy', 'products'] as const,
  settings: ['pharmacy', 'settings'] as const,
  suppliers: ['pharmacy', 'suppliers'] as const,
  responsibles: (facilityId: string) => ['pharmacy', 'responsibles', facilityId] as const,
  pharmacists: (facilityId: string) => ['pharmacy', 'pharmacists', facilityId] as const,
  receipts: (facilityId: string, since: string) => ['pharmacy', 'receipts', facilityId, since] as const,
  receipt: (receiptId: string) => ['pharmacy', 'receipt', receiptId] as const,
  facilityBatches: (facilityId: string) => ['pharmacy', 'facility-batches', facilityId] as const,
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

export function useSetExpiryAlertDays() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.setExpiryAlertDays, onSettled: invalidate })
}

export function useSaveSupplier() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.saveSupplier, onSettled: invalidate })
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
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.recordReceipt, onSettled: invalidate })
}

export function useCancelReceipt() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.cancelReceipt, onSettled: invalidate })
}

export function useFacilityBatches(facilityId: string) {
  return useQuery({
    queryKey: pharmacyKeys.facilityBatches(facilityId),
    queryFn: () => service.listFacilityBatches(facilityId),
    enabled: facilityId !== '',
  })
}
