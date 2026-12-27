import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/waiverService'

export const waiverKeys = {
  all: ['waivers'] as const,
  pending: ['waivers', 'pending'] as const,
  recent: ['waivers', 'recent'] as const,
  report: (facilityId: string, month: string) => ['waivers', 'report', facilityId, month] as const,
}

/** Demandes en attente : rafraîchies toutes les 20 s (le caissier attend avec le patient). */
export function usePendingWaivers() {
  return useQuery({ queryKey: waiverKeys.pending, queryFn: service.listPendingWaivers, refetchInterval: 20_000 })
}

export function useRecentDecisions() {
  return useQuery({ queryKey: waiverKeys.recent, queryFn: service.listRecentDecisions })
}

/** Rapport d'un mois ; `month` = AAAA-MM. */
export function useWaiverReport(facilityId: string, month: string) {
  return useQuery({
    queryKey: waiverKeys.report(facilityId, month),
    queryFn: () => service.getWaiverReport(facilityId, month),
    enabled: facilityId !== '' && /^\d{4}-\d{2}$/.test(month),
  })
}

export function useDecideWaiver() {
  const queryClient = useQueryClient()
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: waiverKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['billing'] }),
      queryClient.invalidateQueries({ queryKey: ['cash'] }),
    ])
  // Refus (déjà décidée ailleurs, retirée…) : on recharge aussi pour montrer l'état réel.
  return useMutation({ mutationFn: (input: service.DecisionInput) => service.decideWaiver(input), onSuccess: invalidate, onError: invalidate })
}
