import { useEffect, useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/consultationService'
import { drugOf } from '../components/consultationForm'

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

/**
 * Contre-indications de la saisie en cours, relues peu après chaque changement.
 * `current` : le résultat affiché est bien celui de ce qui est à l'écran.
 */
export function usePrescriptionCheck(id: string, payload: Pick<service.DraftPayload, 'items' | 'cares' | 'diagnoses'>) {
  const wanted = JSON.stringify({ items: payload.items, cares: payload.cares, diagnoses: payload.diagnoses })
  const [asked, setAsked] = useState(wanted)
  useEffect(() => {
    const timer = setTimeout(() => setAsked(wanted), 500)
    return () => clearTimeout(timer)
  }, [wanted])
  const needed = payload.items.length > 0 || payload.cares.length > 0
  const query = useQuery({
    // Hors de « consultations » : un enregistrement ou une signature ne relance pas le contrôle.
    queryKey: ['prescription-safety', id, asked],
    queryFn: async () => {
      const sent = JSON.parse(asked) as typeof payload
      const check = await service.checkPrescription(id, sent)
      return { ...check, drugs: sent.items.map(drugOf) }
    },
    enabled: needed,
    placeholderData: keepPreviousData,
    staleTime: 0,
  })
  return {
    alerts: needed ? query.data?.alerts ?? [] : [],
    /** Médicament de chaque ligne contrôlée, dans l'ordre des alertes. */
    drugs: query.data?.drugs ?? [],
    needed,
    fingerprint: query.data?.fingerprint ?? '',
    current: !needed || (asked === wanted && query.isSuccess && !query.isFetching && !query.isPlaceholderData),
    error: needed ? query.error : null,
    refetch: query.refetch,
  }
}

export function usePastPrescriptions(patientId: string) {
  return useQuery({
    queryKey: ['consultations', 'prescriptions', patientId],
    queryFn: () => service.listPastPrescriptions(patientId),
    enabled: patientId !== '',
  })
}

/** Signe (et termine le passage si un ticket est donné). */
export function useSign(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ expectedUpdatedAt, ticketId, override }: { expectedUpdatedAt: string; ticketId?: string; override?: service.SafetyOverride }) =>
      service.signConsultation(id, expectedUpdatedAt, ticketId, override),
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
