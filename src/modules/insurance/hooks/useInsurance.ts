import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/insuranceService'
import type { CardDraft, PatientCard } from '../types'

export const insuranceKeys = {
  insurers: ['insurance', 'insurers'] as const,
  status: (patientId: string) => ['insurance', 'status', patientId] as const,
  cards: (patientId: string) => ['insurance', 'cards', patientId] as const,
}

/** N° de police comparé sans espaces, tirets ni casse (comme la base). */
export function policyKey(policyNumber: string): string {
  return policyNumber.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Taux d'une police déjà connue (lus quand l'accueil quitte le champ « N° de police »). */
export function usePolicyRates(insurerId: string, policyNumber: string) {
  const key = policyNumber.trim()
  return useQuery({
    queryKey: ['insurance', 'policy', insurerId, policyKey(key)],
    queryFn: () => service.getPolicyRates(insurerId, key),
    enabled: insurerId !== '' && key !== '',
    staleTime: 60_000,
  })
}

export function useInsurers(enabled = true) {
  return useQuery({ queryKey: insuranceKeys.insurers, queryFn: service.listInsurers, enabled })
}

export function useInsuranceStatus(patientId: string, enabled = true) {
  return useQuery({
    queryKey: insuranceKeys.status(patientId),
    queryFn: () => service.getInsuranceStatus(patientId),
    enabled: enabled && patientId !== '',
  })
}

export function usePatientCards(patientId: string, enabled = true) {
  return useQuery({
    queryKey: insuranceKeys.cards(patientId),
    queryFn: () => service.listPatientCards(patientId),
    enabled: enabled && patientId !== '',
  })
}

/** Après un changement de carte : état, cartes, fiche patient et devis de la caisse. */
function useInvalidate(patientId: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['insurance', 'status', patientId] }),
      queryClient.invalidateQueries({ queryKey: ['insurance', 'cards', patientId] }),
      queryClient.invalidateQueries({ queryKey: ['patients', 'detail', patientId] }),
      queryClient.invalidateQueries({ queryKey: ['cash', 'quote'] }),
    ])
}

export function useAddCard(patientId: string) {
  const invalidate = useInvalidate(patientId)
  return useMutation({
    mutationFn: ({ draft, replacesId }: { draft: CardDraft; replacesId?: string }) => service.addCard(patientId, draft, replacesId),
    onSuccess: invalidate,
    // Conflit (carte changée ailleurs) : on recharge pour montrer l'état réel.
    onError: invalidate,
  })
}

export function useUpdateCard(patientId: string) {
  const invalidate = useInvalidate(patientId)
  return useMutation({
    mutationFn: ({ card, draft }: { card: PatientCard; draft: CardDraft }) => service.updateCard(card, draft),
    onSuccess: invalidate,
    onError: invalidate,
  })
}

export function useCancelCard(patientId: string) {
  const invalidate = useInvalidate(patientId)
  return useMutation({
    mutationFn: ({ card, reason }: { card: PatientCard; reason: string }) => service.cancelCard(card, reason),
    onSuccess: invalidate,
    onError: invalidate,
  })
}

export function useSetInsuranceType(patientId: string) {
  const invalidate = useInvalidate(patientId)
  return useMutation({
    mutationFn: ({ expectedUpdatedAt, type }: { expectedUpdatedAt: string; type: 'INSURED' | 'UNINSURED' }) =>
      service.setInsuranceType(patientId, expectedUpdatedAt, type),
    onSuccess: invalidate,
    onError: invalidate,
  })
}

export function useRecordAttestation(patientId: string) {
  const invalidate = useInvalidate(patientId)
  return useMutation({
    mutationFn: ({ insuranceId, reference, attestedOn }: { insuranceId: string; reference: string; attestedOn: string }) =>
      service.recordAttestation(insuranceId, reference, attestedOn),
    onSuccess: invalidate,
    onError: invalidate,
  })
}
