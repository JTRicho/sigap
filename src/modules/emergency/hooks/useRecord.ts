import { useQuery } from '@tanstack/react-query'
import * as service from '../services/recordService'
import type { VisitVersion } from '../types'
import { useWrite } from './useEmergency'

/** Dossier et soins relus toutes les 30 secondes : plusieurs personnes s'occupent du même patient. */
const REFRESH = 30_000

export function useRecord(visitId: string) {
  return useQuery({
    queryKey: ['emergency', 'record', visitId], queryFn: () => service.getRecord(visitId), refetchInterval: REFRESH,
    enabled: visitId !== '',
    // Sans réseau, la relecture échoue tout de suite au lieu de bloquer les boutons.
    networkMode: 'always',
  })
}
/** Passage aux urgences auquel appartient une consultation : allergies à voir avant de prescrire. */
export function useVisitOfEncounter(encounterId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['emergency', 'record', 'encounter', encounterId], queryFn: () => service.getVisitOfEncounter(encounterId), enabled, refetchInterval: REFRESH,
  })
}
export function useCares(visitId: string) {
  return useQuery({ queryKey: ['emergency', 'cares', visitId], queryFn: () => service.listCares(visitId), refetchInterval: REFRESH })
}
export function useVisitUnlinked(visitId: string) {
  return useQuery({ queryKey: ['emergency', 'unlinked', visitId], queryFn: () => service.listUnlinked(visitId), refetchInterval: REFRESH })
}
export function useBilling(visitId: string) {
  return useQuery({ queryKey: ['emergency', 'billing', visitId], queryFn: () => service.getBilling(visitId), refetchInterval: 60_000 })
}
export function usePastVisits(patientId: string, enabled: boolean) {
  return useQuery({ queryKey: ['emergency', 'patient', patientId], queryFn: () => service.listForPatient(patientId), enabled })
}
export function usePendingOrders(doctorId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['emergency', 'pending-orders', doctorId], queryFn: () => service.listPendingOrders(doctorId),
    enabled: enabled && doctorId !== '', refetchInterval: 60_000,
  })
}
export function useEmergencyDoctors(facilityId: string) {
  return useQuery({ queryKey: ['emergency', 'doctors', facilityId], queryFn: () => service.listDoctors(facilityId), staleTime: 600_000 })
}

export function useStartCare() {
  return useWrite(service.startCare)
}
export function useRestartConsultation() {
  return useWrite(service.restartConsultation)
}
export function useUpdateVisit() {
  return useWrite((v: { visit: VisitVersion; input: Parameters<typeof service.updateVisit>[1] }) => service.updateVisit(v.visit, v.input))
}
export function useDecideOutcome() {
  return useWrite((v: { visit: VisitVersion; input: service.OutcomeInput }) => service.decideOutcome(v.visit, v.input))
}
export function useRevokeOutcome() {
  return useWrite((v: { visit: VisitVersion; reason: string }) => service.revokeOutcome(v.visit, v.reason))
}
export function useCorrectDeath() {
  return useWrite((v: { visit: VisitVersion; input: { reason: string; outcome: string; destination: string } }) => service.correctDeath(v.visit, v.input))
}
export function useConfirmDeparture() {
  return useWrite((v: { visit: VisitVersion; at?: string }) => service.confirmDeparture(v.visit, v.at))
}
export function useOrderCare() {
  return useWrite(service.orderCare)
}
export function useAnswerVerbal() {
  return useWrite((v: { care: VisitVersion; confirmed: boolean; note: string }) => service.answerVerbalCare(v.care, v.confirmed, v.note))
}
export function useCloseCare() {
  return useWrite((v: { care: VisitVersion; action: 'cancel' | 'error'; reason: string }) => service.closeCare(v.care, v.action, v.reason))
}

/** Noter un soin prescrit, ou un soin déjà fait sur ordre oral. */
export type NoteCareInput =
  | ({ kind: 'ordered' } & Parameters<typeof service.recordCare>[0])
  | ({ kind: 'verbal' } & Parameters<typeof service.recordVerbalCare>[0])
export function useNoteCare() {
  return useWrite((v: NoteCareInput) => {
    if (v.kind === 'ordered') {
      const { kind: _, ...input } = v
      return service.recordCare(input)
    }
    const { kind: _, ...input } = v
    return service.recordVerbalCare(input)
  })
}
