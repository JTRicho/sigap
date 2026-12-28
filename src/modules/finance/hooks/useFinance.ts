import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ServiceError } from '@/core/data/serviceError'
import * as service from '../services/financeService'

export const financeKeys = {
  all: ['finance'] as const,
  sessions: ['finance', 'sessions'] as const,
  session: (id: string) => ['finance', 'session', id] as const,
  catalog: ['finance', 'catalog'] as const,
  catalogHistory: (id: string) => ['finance', 'catalog-history', id] as const,
  hospitalRates: ['finance', 'hospital-rates'] as const,
  insurers: ['finance', 'insurers'] as const,
  insurerHistory: (id: string) => ['finance', 'insurer-history', id] as const,
  receivables: (from: string, to: string) => ['finance', 'receivables', from, to] as const,
  attestations: (activeOnly: boolean) => ['finance', 'attestations', activeOnly] as const,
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
      queryClient.invalidateQueries({ queryKey: ['treasury'] }),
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

/** Un prix ou une prestation a changé : tout ce qui montre le catalogue est relu. */
function refreshCatalog(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: financeKeys.catalog }),
    queryClient.invalidateQueries({ queryKey: ['finance', 'catalog-history'] }),
    queryClient.invalidateQueries({ queryKey: ['finance', 'visit-types'] }),
    queryClient.invalidateQueries({ queryKey: ['cash', 'catalog'] }),
    queryClient.invalidateQueries({ queryKey: ['cash', 'quote'] }),
    queryClient.invalidateQueries({ queryKey: ['lab'] }),
    queryClient.invalidateQueries({ queryKey: ['imaging'] }),
  ])
}

/** Modifié entre-temps : on recharge pour que le prochain essai parte de la bonne version. */
function rereadOnConflict(queryClient: QueryClient, error: Error) {
  if (error instanceof ServiceError && error.code === '40001') {
    return queryClient.invalidateQueries({ queryKey: financeKeys.catalog })
  }
}

export function useSaveCatalogItem() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: service.CatalogItemInput) => service.saveCatalogItem(input),
    onSuccess: () => refreshCatalog(queryClient),
    onError: (error) => rereadOnConflict(queryClient, error),
  })
}

export function useSaveServicePrices() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (prices: service.ServicePriceInput[]) => service.saveServicePrices(prices),
    onSuccess: () => refreshCatalog(queryClient),
    onError: (error) => rereadOnConflict(queryClient, error),
  })
}

export function useSetServicesActive() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ ids, active }: { ids: string[]; active: boolean }) => service.setServicesActive(ids, active),
    onSuccess: () => refreshCatalog(queryClient),
  })
}

export function useServiceFamilies() {
  return useQuery({ queryKey: ['finance', 'service-families'], queryFn: service.listServiceFamilies, staleTime: Infinity })
}

export function useServiceUses(enabled: boolean) {
  return useQuery({ queryKey: ['finance', 'service-uses'], queryFn: service.listServiceUses, enabled })
}

export function useCatalogHistory(serviceId: string | null) {
  return useQuery({
    queryKey: financeKeys.catalogHistory(serviceId ?? ''),
    queryFn: () => service.catalogItemHistory(serviceId!),
    enabled: serviceId !== null,
  })
}

export function useInsurerList(enabled = true) {
  return useQuery({ queryKey: financeKeys.insurers, queryFn: service.listInsurers, enabled })
}

export function useInsurerHistory(insurerId: string | null) {
  return useQuery({
    queryKey: financeKeys.insurerHistory(insurerId ?? ''),
    queryFn: () => service.insurerHistory(insurerId!),
    enabled: insurerId !== null,
  })
}

export function useSaveInsurer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: service.InsurerInput) => service.saveInsurer(input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.insurers }),
        queryClient.invalidateQueries({ queryKey: ['finance', 'insurer-history'] }),
        // Liste déroulante de l'accueil et devis de la caisse (assureur suspendu).
        queryClient.invalidateQueries({ queryKey: ['insurance'] }),
        queryClient.invalidateQueries({ queryKey: ['cash', 'quote'] }),
        // Nom ou code changé : les montants dus l'affichent.
        queryClient.invalidateQueries({ queryKey: ['finance', 'receivables'] }),
      ]),
    onError: (error) => {
      if (error instanceof ServiceError && error.code === '40001') {
        return queryClient.invalidateQueries({ queryKey: financeKeys.insurers })
      }
    },
  })
}

export function useInsurerReceivables(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.receivables(from, to),
    queryFn: () => service.insurerReceivables(from, to),
    enabled,
  })
}

export function useHospitalRates() {
  return useQuery({ queryKey: financeKeys.hospitalRates, queryFn: service.getHospitalRates })
}

/** Change l'acte d'une catégorie de chambre ou d'un type de soin ; la caisse voit le nouveau prix tout de suite. */
export function useSetHospitalRate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (save: () => Promise<void>) => save(),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.hospitalRates }),
        queryClient.invalidateQueries({ queryKey: financeKeys.catalog }),
        queryClient.invalidateQueries({ queryKey: ['cash'] }),
      ]),
  })
}

export function useRenewalAttestations(activeOnly: boolean) {
  return useQuery({ queryKey: financeKeys.attestations(activeOnly), queryFn: () => service.listRenewalAttestations(activeOnly) })
}

/** Retrait d'une dérogation : liste, état des cartes à l'accueil et devis de la caisse rechargés. */
export function useWithdrawAttestation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => service.withdrawAttestation(id, reason),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['finance', 'attestations'] }),
        queryClient.invalidateQueries({ queryKey: ['insurance'] }),
        queryClient.invalidateQueries({ queryKey: ['cash', 'quote'] }),
      ]),
  })
}
