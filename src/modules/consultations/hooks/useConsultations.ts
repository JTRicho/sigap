import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/consultationService'

export const consultationKeys = {
  all: ['consultations'] as const,
  detail: (id: string) => ['consultations', 'detail', id] as const,
  today: (facilityId: string) => ['consultations', 'today', facilityId] as const,
  mine: (facilityId: string, doctorId: string) => ['consultations', 'today', facilityId, doctorId] as const,
  diagnoses: ['consultations', 'diagnoses'] as const,
  medications: ['consultations', 'medications'] as const,
}

export function useConsultation(id: string) {
  return useQuery({ queryKey: consultationKeys.detail(id), queryFn: () => service.getConsultation(id), enabled: id !== '' })
}

/** Celles du médecin connecté, relues à chaque retour sur l'accueil. */
export function useMyConsultationsToday(facilityId: string, doctorId: string) {
  return useQuery({
    queryKey: consultationKeys.mine(facilityId, doctorId),
    queryFn: () => service.listToday(facilityId, doctorId),
    staleTime: 0,
    refetchInterval: 60_000,
  })
}

export function useTodayConsultations(facilityId: string) {
  return useQuery({
    queryKey: consultationKeys.today(facilityId),
    queryFn: () => service.listToday(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Listes de référence : changent rarement. */
export function useDiagnoses() {
  return useQuery({ queryKey: consultationKeys.diagnoses, queryFn: () => service.listDiagnoses(), staleTime: 3_600_000 })
}
export function useMedications() {
  return useQuery({ queryKey: consultationKeys.medications, queryFn: () => service.listMedications(), staleTime: 3_600_000 })
}

function useInvalidate() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: consultationKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['queue'] }),
      // Le dossier des urgences montre si la consultation est signée.
      queryClient.invalidateQueries({ queryKey: ['emergency', 'record'] }),
    ])
}

export function useStartConsultation() {
  return useMutation({ mutationFn: (ticketId: string) => service.startConsultation(ticketId) })
}

export function useSaveDraft(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ expectedUpdatedAt, payload }: { expectedUpdatedAt: string; payload: service.DraftPayload }) =>
      service.saveDraft(id, expectedUpdatedAt, payload),
    onSuccess: invalidate,
  })
}

/** Signe (et termine le passage si un ticket est donné). */
export function useSign(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ expectedUpdatedAt, ticketId }: { expectedUpdatedAt: string; ticketId?: string }) =>
      service.signConsultation(id, expectedUpdatedAt, ticketId),
    onSuccess: invalidate,
  })
}

export function useAbandon(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ expectedUpdatedAt, reason, next }: { expectedUpdatedAt: string; reason: string; next: service.AbandonNext }) =>
      service.abandonConsultation(id, expectedUpdatedAt, reason, next),
    onSuccess: invalidate,
  })
}

export function useTakeOver(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (reason: string) => service.takeOver(id, reason), onSuccess: invalidate })
}

export function useConsultationOfEncounter(encounterId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['consultations', 'encounter', encounterId],
    queryFn: () => service.findByEncounter(encounterId),
    enabled: enabled && encounterId !== '',
  })
}

export function usePatientConsultations(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['consultations', 'patient', patientId],
    queryFn: () => service.listForPatient(patientId),
    enabled: enabled && patientId !== '',
  })
}

export function useAddAddendum(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (content: string) => service.addAddendum(id, content), onSuccess: invalidate })
}
