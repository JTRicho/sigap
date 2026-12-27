import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/normalizationService'

const KEY = ['normalization']

export function useNormalization(invoiceId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...KEY, 'invoice', invoiceId],
    queryFn: () => service.getNormalization(invoiceId),
    enabled: enabled && invoiceId !== '',
    // Un envoi en cours, peut-être depuis un autre poste : l'écran suit.
    refetchInterval: (q) => (q.state.data?.sale?.status === 'PENDING' || q.state.data?.credit_note?.status === 'PENDING' ? 5_000 : false),
  })
}

export function useNormalizationsToDo(facilityId: string) {
  return useQuery({ queryKey: [...KEY, 'to-do', facilityId], queryFn: () => service.listNormalizationsToDo(facilityId), enabled: facilityId !== '', refetchInterval: 60_000 })
}

export function useFiscalSettings() {
  return useQuery({ queryKey: [...KEY, 'settings'], queryFn: service.getFiscalSettings })
}

function useAction<I>(mutationFn: (input: I) => Promise<void>) {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn, onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }) })
}

export const useNormalizeInvoice = () => useAction(service.normalizeInvoice)
export const useResolveNormalization = () => useAction(({ id, code }: { id: string; code: string }) => service.resolveNormalization(id, code))
export const useSetFiscalSettings = () => useAction(service.setFiscalSettings)
