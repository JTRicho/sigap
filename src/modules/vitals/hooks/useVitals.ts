import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/vitalsService'
import type { VitalMeasures } from '../types'

export const vitalsKeys = {
  all: ['vitals'] as const,
  patient: (patientId: string) => ['vitals', 'patient', patientId] as const,
  today: (facilityId: string) => ['vitals', 'today', facilityId] as const,
  detail: (id: string) => ['vitals', 'detail', id] as const,
}

export function usePatientVitals(patientId: string, enabled = true, refetchInterval?: number) {
  return useQuery({
    queryKey: vitalsKeys.patient(patientId),
    queryFn: () => service.listForPatient(patientId),
    enabled,
    refetchInterval,
  })
}

export function useTodayVitals(facilityId: string) {
  return useQuery({
    queryKey: vitalsKeys.today(facilityId),
    queryFn: () => service.listToday(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

export function useVitalSigns(id: string) {
  return useQuery({ queryKey: vitalsKeys.detail(id), queryFn: () => service.getVitalSigns(id), enabled: id !== '' })
}

/** Après une saisie : constantes, et file d'attente (le ticket a pu être terminé). */
function useInvalidate() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: vitalsKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['queue'] }),
    ])
}

export function useRecordVitals() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: service.recordVitalSigns, onSuccess: invalidate })
}

export function useCorrectVitals(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ expectedUpdatedAt, measures }: { expectedUpdatedAt: string; measures: VitalMeasures }) =>
      service.correctVitalSigns(id, expectedUpdatedAt, measures),
    onSuccess: invalidate,
    // Corrigées entre-temps par un collègue : on relit, pour repartir de la dernière version.
    onError: invalidate,
  })
}

export function useMarkEnteredInError(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (expectedUpdatedAt: string) => service.markEnteredInError(id, expectedUpdatedAt),
    onSuccess: invalidate,
  })
}
