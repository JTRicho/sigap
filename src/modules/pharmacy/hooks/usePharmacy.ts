import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/pharmacyService'

export const pharmacyKeys = {
  all: ['pharmacy'] as const,
  stock: (facilityId: string) => ['pharmacy', 'stock', facilityId] as const,
  product: (productId: string, facilityId: string) => ['pharmacy', 'product', productId, facilityId] as const,
  movements: (batchId: string) => ['pharmacy', 'movements', batchId] as const,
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

function useInvalidate() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: pharmacyKeys.all })
}

export function useSetBatchStatus() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.setBatchStatus, onSuccess: invalidate })
}

export function useRecordStockExit() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.recordStockExit, onSuccess: invalidate })
}
