import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isCleared } from '@/modules/laboratory/components/labDisplay'
import * as service from '../services/imagingService'

export const imagingKeys = {
  all: ['imaging'] as const,
  exams: (withPrices: boolean) => ['imaging', 'exams', withPrices] as const,
  patient: (patientId: string) => ['imaging', 'patient', patientId] as const,
  pending: (patientId: string, facilityId: string, examIds: string[]) => ['imaging', 'pending', patientId, facilityId, examIds] as const,
  // Hors de « imaging » : relue à chaque ouverture, mais pas après la réalisation (la base ne la donne alors plus).
  pregnancy: (patientId: string, facilityId: string) => ['imaging-pregnancy', patientId, facilityId] as const,
  billing: (orderId: string) => ['imaging', 'billing', orderId] as const,
  detail: (orderId: string) => ['imaging', 'detail', orderId] as const,
  catalog: ['imaging', 'catalog'] as const,
  services: ['imaging', 'services'] as const,
  results: (facilityId: string, prescriberId: string, seen: boolean) => ['imaging', 'results', facilityId, prescriberId, seen] as const,
  worklist: (facilityId: string, since: string) => ['imaging', 'worklist', facilityId, since] as const,
}

/** Examens proposés : change rarement. */
export function useImagingExams(withPrices: boolean) {
  return useQuery({ queryKey: imagingKeys.exams(withPrices), queryFn: () => service.listExams(withPrices), staleTime: 600_000 })
}

/** Examens cochés déjà demandés et pas encore rendus. */
export function usePendingExams(patientId: string, facilityId: string, examIds: string[]) {
  const ids = [...examIds].sort()
  return useQuery({
    queryKey: imagingKeys.pending(patientId, facilityId, ids),
    queryFn: () => service.listPendingExams(patientId, facilityId, ids),
    // La base refuse plus de 15 examens à la fois.
    enabled: patientId !== '' && facilityId !== '' && ids.length > 0 && ids.length <= 15,
  })
}

export function usePregnancyCheck(patientId: string, facilityId: string, enabled: boolean) {
  return useQuery({
    queryKey: imagingKeys.pregnancy(patientId, facilityId),
    queryFn: () => service.getPregnancyCheck(patientId, facilityId),
    staleTime: 0,
    enabled: enabled && patientId !== '' && facilityId !== '',
  })
}

export function usePatientImagingOrders(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: imagingKeys.patient(patientId),
    queryFn: () => service.listForPatient(patientId),
    enabled: enabled && patientId !== '',
  })
}

export function useImagingOrder(orderId: string, refetchInterval?: number) {
  return useQuery({
    queryKey: imagingKeys.detail(orderId),
    queryFn: () => service.getOrder(orderId),
    refetchInterval,
    enabled: orderId !== '',
    staleTime: 0,
    // Hors ligne : une erreur visible, plutôt qu'une copie ancienne présentée comme à jour.
    networkMode: 'always',
    refetchOnReconnect: true,
  })
}

/** Où en est le paiement (à payer, payé, dispensé…). */
export function useImagingBilling(orderId: string, enabled: boolean) {
  return useQuery({
    queryKey: imagingKeys.billing(orderId),
    queryFn: () => service.getOrderBilling(orderId),
    enabled: enabled && orderId !== '',
    staleTime: 0,
    // Le patient paie pendant que la radiologie attend devant l'écran.
    refetchInterval: ({ state }) => (isCleared(state.data?.status) ? false : 30_000),
  })
}

/** Liste de la radiologie : rafraîchie toutes les 30 secondes (les demandes arrivent pendant ce temps). */
export function useImagingWorklist(facilityId: string, since = '') {
  return useQuery({
    queryKey: imagingKeys.worklist(facilityId, since),
    queryFn: () => service.getWorklist(facilityId, since || undefined),
    enabled: facilityId !== '',
    refetchInterval: 30_000,
  })
}

/** Après un refus aussi, on relit : l'écran montre l'état réel, et la liste de la caisse suit. */
function useImagingMutation<T, R>(fn: (input: T) => Promise<R>) {
  const queryClient = useQueryClient()
  return useMutation({
    // Hors ligne : échouer tout de suite plutôt que d'envoyer la demande plus tard, à l'insu de l'utilisateur.
    networkMode: 'always',
    mutationFn: fn,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: imagingKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['cash'] }),
      ]),
  })
}

export function useRequestImagingOrder() {
  return useImagingMutation(service.requestOrder)
}
export function useRequestExternalImagingOrder() {
  return useImagingMutation(service.requestExternalOrder)
}
export function useCancelImagingOrder() {
  return useImagingMutation(({ orderId, reason }: { orderId: string; reason: string }) => service.cancelOrder(orderId, reason))
}

export function useScheduleOrder() {
  return useImagingMutation(service.scheduleOrder)
}
export function usePerformExam() {
  return useImagingMutation(service.performExam)
}
export function useRedoExam() {
  return useImagingMutation(service.redoExam)
}
export function useMarkNotDone() {
  return useImagingMutation(service.markNotDone)
}
export function useRestoreItem() {
  return useImagingMutation(service.restoreItem)
}
export function useSaveReport() {
  return useImagingMutation(service.saveReport)
}
export function useValidateReport() {
  return useImagingMutation(service.validateReport)
}
export function useCorrectReport() {
  return useImagingMutation(service.correctReport)
}

export function useAttachFile() {
  return useImagingMutation(service.attachFile)
}
export function useWithdrawFile() {
  return useImagingMutation(service.withdrawFile)
}

/** Fichier ouvert à l'écran : gardé une minute (allers-retours entre images), hors de « imaging » pour ne pas être rechargé. */
export function useImagingFile(path: string) {
  return useQuery({
    queryKey: ['imaging-file', path],
    queryFn: () => service.downloadFile(path),
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
    networkMode: 'always',
  })
}

export function useImagingCatalog() {
  return useQuery({ queryKey: imagingKeys.catalog, queryFn: service.listCatalogExams })
}
export function useImagingServices() {
  return useQuery({ queryKey: imagingKeys.services, queryFn: service.listImagingServices })
}
export function useSaveExam() {
  return useImagingMutation(service.saveExam)
}

/** Comptes rendus des demandes d'un prescripteur, à voir ou déjà vus : relus toutes les minutes. */
export function useImagingResults(facilityId: string, prescriberId: string, seen: boolean, enabled = true) {
  return useQuery({
    queryKey: imagingKeys.results(facilityId, prescriberId, seen),
    queryFn: () => service.listOwnResults(facilityId, prescriberId, seen),
    enabled: enabled && facilityId !== '',
    refetchInterval: 60_000,
  })
}
export function useMarkImagingSeen() {
  return useImagingMutation(service.markSeen)
}
