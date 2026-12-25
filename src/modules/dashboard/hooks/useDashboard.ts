import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getDashboard } from '../services/dashboardService'

/** Relu à chaque retour sur l'accueil, puis toutes les minutes. */
export function useDashboard(facilityId: string, role: string | null) {
  return useQuery({
    queryKey: ['dashboard', facilityId, role],
    queryFn: () => getDashboard(facilityId, role),
    enabled: facilityId !== '',
    staleTime: 0,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  })
}
