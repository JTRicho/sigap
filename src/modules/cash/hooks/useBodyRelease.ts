import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/bodyReleaseService'

/** Sous « billing » : un encaissement ou une nouvelle facture le relit aussitôt. */
const KEY = ['billing', 'body-release'] as const

export function useBodyRelease(patientId: string, facilityId: string) {
  return useQuery({
    queryKey: [...KEY, patientId, facilityId],
    queryFn: () => service.getBodyRelease({ patientId, facilityId }),
    enabled: patientId !== '' && facilityId !== '',
    // La famille paie à la caisse pendant que l'accueil attend devant cet écran.
    refetchInterval: 30_000,
  })
}

export function useRecordBodyRelease() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: service.recordBodyRelease, onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }) })
}

export function useDecideBodyRelease() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: service.decideBodyRelease, onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }) })
}
