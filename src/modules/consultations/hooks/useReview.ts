import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/reviewService'

const reviewKey = (consultationId: string) => ['consultations', 'review', consultationId] as const

export function useReviewEnabled(facilityId: string) {
  return useQuery({
    queryKey: ['ai-settings', 'consultation-review', facilityId],
    queryFn: () => service.isReviewEnabled(facilityId),
    staleTime: 600_000,
  })
}

export function useReviewState(consultationId: string, enabled: boolean) {
  return useQuery({
    queryKey: reviewKey(consultationId),
    queryFn: () => service.getReviewState(consultationId),
    enabled,
    refetchInterval: ({ state }) => (state.data?.pending ? 5_000 : false),
  })
}

/** Enregistre la saisie puis la fait relire. `prepare` rend la version enregistrée, ou null si l'enregistrement est refusé. */
export function useRequestReview(consultationId: string, prepare: () => Promise<string | null>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const version = await prepare()
      if (version) await service.requestReview(consultationId, version)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: reviewKey(consultationId) }),
  })
}

export function useDecideRemark(consultationId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ remarkId, decision }: { remarkId: string; decision: service.Decision }) => service.decideRemark(remarkId, decision),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: reviewKey(consultationId) }),
  })
}
