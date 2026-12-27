import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/careSuppliesService'

const keys = {
  toBill: (facilityId: string) => ['cash', 'care-supplies', 'to-bill', facilityId] as const,
  lines: (requestId: string) => ['cash', 'care-supplies', 'lines', requestId] as const,
}

/** Articles de soins à encaisser (rafraîchis toutes les minutes : la pharmacie valide pendant ce temps). */
export function useCareSuppliesToBill(facilityId: string) {
  return useQuery({
    queryKey: keys.toBill(facilityId),
    queryFn: () => service.listCareSuppliesToBill(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

export function useCareSupplyLines(requestId: string) {
  return useQuery({
    queryKey: keys.lines(requestId),
    queryFn: () => service.listCareSupplyLines(requestId),
    enabled: requestId !== '',
  })
}

export function useBillCareSupplies() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: service.billCareSupplies,
    // Non attendu : le reçu s’ouvre sans attendre que la liste soit relue.
    onSettled: () => { void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['cash'] }),
      queryClient.invalidateQueries({ queryKey: ['pharmacy'] }),
    ]) },
  })
}
