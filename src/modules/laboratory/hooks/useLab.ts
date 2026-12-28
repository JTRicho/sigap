import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/labService'
import type { LabRangeInput } from '../types'

export const labKeys = {
  all: ['lab'] as const,
  tests: (withPrices: boolean) => ['lab', 'tests', withPrices] as const,
  patient: (patientId: string) => ['lab', 'patient', patientId] as const,
  pendingTests: (patientId: string, facilityId: string, testIds: string[]) => ['lab', 'pending-tests', patientId, facilityId, testIds] as const,
  billing: (orderId: string) => ['lab', 'billing', orderId] as const,
  detail: (orderId: string) => ['lab', 'detail', orderId] as const,
  worklist: (facilityId: string, since: string) => ['lab', 'worklist', facilityId, since] as const,
  catalog: ['lab', 'catalog'] as const,
  results: (facilityId: string, prescriberId: string, seen: boolean) => ['lab', 'results', facilityId, prescriberId, seen] as const,
  services: ['lab', 'services'] as const,
  openOrders: (testId: string) => ['lab', 'open-orders', testId] as const,
  history: (testId: string) => ['lab', 'catalog-history', testId] as const,
}

/** Catalogue des examens : change rarement. */
export function useLabTests(withPrices: boolean) {
  return useQuery({ queryKey: labKeys.tests(withPrices), queryFn: () => service.listLabTests(withPrices), staleTime: 600_000 })
}

/** Examens du patient demandés et pas encore rendus (pour l'accueil, qui ne lit pas les demandes). */
export function usePendingLabTests(patientId: string, facilityId: string, testIds: string[], enabled: boolean) {
  const ids = [...testIds].sort()
  return useQuery({
    queryKey: labKeys.pendingTests(patientId, facilityId, ids),
    queryFn: () => service.listPendingTests(patientId, facilityId, ids),
    enabled: enabled && patientId !== '' && facilityId !== '' && ids.length > 0,
  })
}

export function usePatientLabOrders(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: labKeys.patient(patientId),
    queryFn: () => service.listForPatient(patientId),
    enabled: enabled && patientId !== '',
  })
}

/** Où en est le paiement (à payer, payé, dispensé…). */
export function useLabOrderBilling(orderId: string, enabled: boolean) {
  return useQuery({
    queryKey: labKeys.billing(orderId),
    queryFn: () => service.getLabOrderBilling(orderId),
    enabled: enabled && orderId !== '',
  })
}

function useInvalidate() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: labKeys.all }),
      // Liste « À facturer, par patient » de la caisse.
      queryClient.invalidateQueries({ queryKey: ['cash'] }),
    ])
}

export function useRequestExternalLabOrder() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.requestExternalLabOrder, onSuccess: invalidate })
}

export function useRequestLabOrder() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.requestLabOrder, onSuccess: invalidate })
}

export function useCancelLabOrder() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) => service.cancelLabOrder(orderId, reason),
    onSuccess: invalidate,
  })
}

/** Liste de travail : rafraîchie toutes les 30 secondes (les demandes arrivent pendant ce temps). */
export function useWorklist(facilityId: string, since: string) {
  return useQuery({
    queryKey: labKeys.worklist(facilityId, since),
    queryFn: () => service.getWorklist(facilityId, since || undefined),
    enabled: facilityId !== '',
    refetchInterval: 30_000,
  })
}

export function useOrderDetail(orderId: string, refetchInterval?: number) {
  return useQuery({ queryKey: labKeys.detail(orderId), queryFn: () => service.getOrderDetail(orderId), enabled: orderId !== '', refetchInterval })
}

function useLabMutation<T, R = unknown>(fn: (input: T) => Promise<R>) {
  const invalidate = useInvalidate()
  // Après un conflit (40001) ou un refus, on relit aussi la demande pour montrer son état réel.
  return useMutation({ mutationFn: fn, onSettled: invalidate })
}

export function useCollectSamples() {
  return useLabMutation((i: { orderId: string; samples: { sample_type: string; collected_at: string }[] }) =>
    service.collectSamples(i.orderId, i.samples))
}
export function useRejectSample() {
  return useLabMutation((i: { sampleId: string; reason: string }) => service.rejectSample(i.sampleId, i.reason))
}
export function useMarkNotDone() {
  return useLabMutation((i: { itemId: string; reason: string }) => service.markNotDone(i.itemId, i.reason))
}
export function useValidateResults() {
  return useLabMutation((i: { itemId: string; updatedAt: string }) => service.validateResults(i.itemId, i.updatedAt))
}

/** Saisie (et validation dans la foulée si demandé), ou correction d'un examen validé. */
export function useSaveResults() {
  return useLabMutation(async (i: {
    itemId: string
    values: { parameter_id: string; value: string }[]
    comment: string
    updatedAt: string
    validate: boolean
    correctionReason?: string
  }) => {
    if (i.correctionReason !== undefined) {
      return service.correctResults(i.itemId, i.values, i.comment, i.correctionReason, i.updatedAt)
    }
    const saved = await service.enterResults(i.itemId, i.values, i.comment, i.updatedAt)
    if (i.validate) await service.validateResults(i.itemId, saved.updated_at)
  })
}

// -----------------------------------------------------------------------------
// Catalogue du laboratoire
// -----------------------------------------------------------------------------
export function useLabCatalog() {
  return useQuery({ queryKey: labKeys.catalog, queryFn: service.listLabCatalog })
}
export function useLabServices(enabled = true) {
  return useQuery({ queryKey: labKeys.services, queryFn: service.listLabServices, enabled })
}
/** Demandes en cours avec cet examen encore à rendre (lu à chaque ouverture : pas de cache). */
export function useLabTestOpenOrders(testId: string | null) {
  return useQuery({
    queryKey: labKeys.openOrders(testId ?? ''),
    queryFn: () => service.countLabTestOpenOrders(testId ?? ''),
    enabled: testId !== null,
    staleTime: 0,
  })
}
/** Historique des changements d'un examen du catalogue. */
export function useLabCatalogHistory(testId: string, enabled: boolean) {
  return useQuery({ queryKey: labKeys.history(testId), queryFn: () => service.labCatalogHistory(testId), enabled, staleTime: 0 })
}
export function useRecordCriticalCall() {
  return useLabMutation(service.recordCriticalCall)
}
export function useRecordHandover() {
  return useLabMutation(service.recordHandover)
}
export function useSaveLabTest() {
  return useLabMutation(service.saveLabTest)
}
export function useSaveLabParameter() {
  return useLabMutation(service.saveLabParameter)
}
export function useSetLabRanges() {
  return useLabMutation((i: { parameterId: string; ranges: LabRangeInput[]; updatedAt: string }) =>
    service.setLabReferenceRanges(i.parameterId, i.ranges, i.updatedAt))
}

// -----------------------------------------------------------------------------
// Retour au prescripteur
// -----------------------------------------------------------------------------
/** Résultats des demandes d'un prescripteur, à voir ou déjà vus : relus toutes les minutes. */
export function useLabResults(facilityId: string, prescriberId: string, seen: boolean, enabled = true) {
  return useQuery({
    queryKey: labKeys.results(facilityId, prescriberId, seen),
    queryFn: () => service.listOwnResults(facilityId, prescriberId, seen),
    enabled: enabled && facilityId !== '',
    refetchInterval: 60_000,
  })
}
export function useMarkResultsSeen() {
  return useLabMutation(({ orderId, seen }: { orderId: string; seen: { id: string; status: string; version: number }[] }) =>
    service.markResultsSeen(orderId, seen))
}
