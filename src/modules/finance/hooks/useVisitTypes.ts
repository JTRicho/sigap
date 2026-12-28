import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/visitTypesService'

const settingsKey = ['finance', 'visit-types'] as const

export function useVisitTypeSettings() {
  return useQuery({ queryKey: settingsKey, queryFn: service.listVisitTypeSettings })
}

export function useVisitTypeCandidates() {
  return useQuery({ queryKey: ['finance', 'visit-type-candidates'], queryFn: service.getVisitTypeCandidates })
}

/** Après l'enregistrement (ou un refus) : la liste des Finances et celle de l'accueil se relisent. */
export function useSaveVisitType() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: service.saveVisitType,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: settingsKey }),
        queryClient.invalidateQueries({ queryKey: ['queue'] }),
      ]),
  })
}
