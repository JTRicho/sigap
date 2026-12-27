import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/suppliesPricesService'

const supplyPricesKey = ['finance', 'supply-prices'] as const

export function useSupplyPrices() {
  return useQuery({ queryKey: supplyPricesKey, queryFn: service.listSupplyPrices })
}

/** Fixe le prix d'un article de soins ; la caisse et le catalogue le voient tout de suite. */
export function useSetSupplyPrice() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: service.setSupplyPrice,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: supplyPricesKey }),
        queryClient.invalidateQueries({ queryKey: ['finance'] }),
        queryClient.invalidateQueries({ queryKey: ['cash'] }),
      ]),
  })
}
