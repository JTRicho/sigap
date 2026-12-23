import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/imagingService'

export const imagingKeys = {
  all: ['imaging'] as const,
  exams: ['imaging', 'exams'] as const,
  patient: (patientId: string) => ['imaging', 'patient', patientId] as const,
  pending: (patientId: string, facilityId: string, examIds: string[]) => ['imaging', 'pending', patientId, facilityId, examIds] as const,
  pregnancy: (patientId: string, facilityId: string) => ['imaging', 'pregnancy', patientId, facilityId] as const,
  billing: (orderId: string) => ['imaging', 'billing', orderId] as const,
  detail: (orderId: string) => ['imaging', 'detail', orderId] as const,
  worklist: (facilityId: string, since: string) => ['imaging', 'worklist', facilityId, since] as const,
}

/** Examens proposés : change rarement. */
export function useImagingExams() {
  return useQuery({ queryKey: imagingKeys.exams, queryFn: service.listExams, staleTime: 600_000 })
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

export function useImagingOrder(orderId: string) {
  return useQuery({ queryKey: imagingKeys.detail(orderId), queryFn: () => service.getOrder(orderId), enabled: orderId !== '' })
}

/** Où en est le paiement (à payer, payé, dispensé…). */
export function useImagingBilling(orderId: string, enabled: boolean) {
  return useQuery({
    queryKey: imagingKeys.billing(orderId),
    queryFn: () => service.getOrderBilling(orderId),
    enabled: enabled && orderId !== '',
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
