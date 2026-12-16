import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/labService'

export const labKeys = {
  all: ['lab'] as const,
  tests: ['lab', 'tests'] as const,
  patient: (patientId: string) => ['lab', 'patient', patientId] as const,
  order: (orderId: string) => ['lab', 'order', orderId] as const,
  billing: (orderId: string) => ['lab', 'billing', orderId] as const,
}

/** Catalogue des examens : change rarement. */
export function useLabTests(enabled = true) {
  return useQuery({ queryKey: labKeys.tests, queryFn: service.listLabTests, enabled, staleTime: 600_000 })
}

export function usePatientLabOrders(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: labKeys.patient(patientId),
    queryFn: () => service.listForPatient(patientId),
    enabled: enabled && patientId !== '',
  })
}

export function useLabOrder(orderId: string) {
  return useQuery({ queryKey: labKeys.order(orderId), queryFn: () => service.getLabOrder(orderId), enabled: orderId !== '' })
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
      // Liste « Examens à encaisser » de la caisse.
      queryClient.invalidateQueries({ queryKey: ['cash'] }),
    ])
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
