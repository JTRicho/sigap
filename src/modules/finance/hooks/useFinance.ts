import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ServiceError } from '@/core/data/serviceError'
import * as service from '../services/financeService'

export const financeKeys = {
  all: ['finance'] as const,
  sessions: ['finance', 'sessions'] as const,
  session: (id: string) => ['finance', 'session', id] as const,
  catalog: ['finance', 'catalog'] as const,
}

export function useSessions() {
  return useQuery({ queryKey: financeKeys.sessions, queryFn: service.listSessions, refetchInterval: 30_000 })
}

export function useSession(sessionId: string) {
  return useQuery({
    queryKey: financeKeys.session(sessionId),
    queryFn: () => service.getSession(sessionId),
    enabled: sessionId !== '',
    // Session ouverte : le caissier peut la clôturer depuis son poste, on suit son état.
    refetchInterval: (query) => (query.state.data?.status === 'OPEN' ? 30_000 : false),
  })
}

export function useFullCatalog() {
  return useQuery({ queryKey: financeKeys.catalog, queryFn: service.listFullCatalog })
}

/** Après un geste du directeur financier : ses écrans, la caisse, les factures et la file. */
function useInvalidateAll() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: financeKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['cash'] }),
      queryClient.invalidateQueries({ queryKey: ['billing'] }),
      queryClient.invalidateQueries({ queryKey: ['queue'] }),
    ])
}

export function useValidateSession() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: ({ sessionId, notes }: { sessionId: string; notes: string }) => service.validateSession(sessionId, notes),
    onSuccess: invalidate,
    // Déjà validée ou changée par quelqu'un d'autre : on recharge pour montrer l'état réel.
    onError: invalidate,
  })
}

export function useForceCloseSession() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: ({ sessionId, countedCash, reason }: { sessionId: string; countedCash: number; reason: string }) =>
      service.forceCloseSession(sessionId, countedCash, reason),
    onSuccess: invalidate,
    onError: invalidate,
  })
}

export function useCancelInvoice() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: ({ invoiceId, reason }: { invoiceId: string; reason: string }) => service.cancelInvoice(invoiceId, reason),
    onSuccess: invalidate,
    onError: invalidate,
  })
}

export function useSaveCatalogItem() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: service.CatalogItemInput) => service.saveCatalogItem(input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.catalog }),
        queryClient.invalidateQueries({ queryKey: ['cash', 'catalog'] }),
      ]),
    onError: (error) => {
      // Modifié entre-temps : on recharge pour que le prochain essai parte de la bonne version.
      if (error instanceof ServiceError && error.code === '40001') {
        return queryClient.invalidateQueries({ queryKey: financeKeys.catalog })
      }
    },
  })
}
