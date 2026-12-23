import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ServiceError } from '@/core/data/serviceError'
import type { Versioned } from '../services/hospitalizationService'
import * as service from '../services/stayRecordService'
import { hospitalizationKeys, useWrite } from './useHospitalization'

/** Relu chaque minute : médecins et infirmiers écrivent en même temps. */
export function useStayRecord(admissionId: string) {
  return useQuery({
    queryKey: hospitalizationKeys.record(admissionId),
    queryFn: () => service.getStayRecord(admissionId),
    enabled: admissionId !== '',
    refetchInterval: 60_000,
  })
}

/**
 * Identifiant d'envoi : gardé tant que la réponse n'est pas arrivée (un second envoi ne crée pas de
 * doublon), renouvelé quand on corrige une saisie que la base a refusée.
 */
export function useRequestId(mutation: { error: Error | null; reset: () => void }) {
  const [id, setId] = useState(() => crypto.randomUUID())
  const onEdit = () => {
    if (mutation.error instanceof ServiceError && mutation.error.code !== null) {
      mutation.reset()
      setId(crypto.randomUUID())
    }
  }
  return { id, onEdit }
}

export function useRecordVisit() {
  return useWrite(service.recordVisit)
}
export function useRecordNote() {
  return useWrite(service.recordNote)
}
export function useMarkError() {
  return useWrite((v: { kind: 'VISIT' | 'NOTE'; entry: Versioned; reason: string }) => service.markError(v.kind, v.entry, v.reason))
}
export function useSetAllergies() {
  return useWrite((v: { admission: Versioned; allergies: string }) => service.setAllergies(v.admission, v.allergies))
}
export function useCorrectAdmissionTime() {
  return useWrite((v: { admission: Versioned; at: string; reason: string }) => service.correctAdmissionTime(v.admission, v.at, v.reason))
}
export function useOrderDischarge() {
  const queryClient = useQueryClient()
  return useWrite(async (v: { admission: Versioned; input: service.DischargeFields }) => {
    await service.orderDischarge(v.admission, v.input)
    // Un décès change aussi le dossier du patient.
    if (v.input.type === 'DECEASED') void queryClient.invalidateQueries({ queryKey: ['patients'] })
  })
}
export function useRevokeDischarge() {
  return useWrite((v: { admission: Versioned; reason: string }) => service.revokeDischarge(v.admission, v.reason))
}
export function useConfirmDeparture() {
  return useWrite((v: { admission: Versioned; at?: string }) => service.confirmDeparture(v.admission, v.at))
}
export function useAddAddendum() {
  return useWrite((v: { dischargeId: string; content: string }) => service.addAddendum(v.dischargeId, v.content))
}
