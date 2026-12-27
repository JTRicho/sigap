import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/careSheetService'
import type { CareSession, SheetCare } from '../types'

const REFRESH = 60_000

export function useCareBoard(facilityId: string) {
  return useQuery({
    queryKey: ['careSheet', 'board', facilityId], queryFn: () => service.listBoard(facilityId),
    enabled: facilityId !== '', refetchInterval: REFRESH,
  })
}

export function usePatientCares(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['careSheet', 'patient', patientId], queryFn: () => service.listPatientCares(patientId),
    enabled: enabled && patientId !== '', refetchInterval: REFRESH,
  })
}

export function useSheetUnlinked(patientId: string, facilityId: string) {
  return useQuery({
    queryKey: ['careSheet', 'unlinked', patientId, facilityId], queryFn: () => service.listUnlinked(patientId, facilityId),
  })
}

/** Après une écriture : la feuille de soins, et les produits encore au service. */
function useWrite<V>(write: (v: V) => Promise<void>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: write,
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: ['careSheet'] }),
      queryClient.invalidateQueries({ queryKey: ['pharmacy'] }),
      // La chronologie du dossier montre les séances.
      queryClient.invalidateQueries({ queryKey: ['patients', 'timeline'] }),
    ]),
    // Écran dépassé (un collègue a noté, le médecin a arrêté) : on relit.
    onError: () => queryClient.invalidateQueries({ queryKey: ['careSheet'] }),
  })
}

export const useRecordSession = () => useWrite(service.recordSession)
export const useMarkSessionError = () =>
  useWrite((v: { session: Pick<CareSession, 'id' | 'updated_at'>; reason: string }) => service.markSessionError(v.session, v.reason))
export const useStopCare = () =>
  useWrite((v: { care: Pick<SheetCare, 'id' | 'updated_at'>; reason: string }) => service.stopCare(v.care, v.reason))
