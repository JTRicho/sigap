import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/surgeryService'
import type { Destination, SafetyPhase, SurgeryDetail, TimeEvent } from '../types'

export const surgeryKeys = {
  all: ['surgery'] as const,
  board: (facilityId: string) => ['surgery', 'board', facilityId] as const,
  detail: (id: string) => ['surgery', 'detail', id] as const,
  patient: (patientId: string) => ['surgery', 'patient', patientId] as const,
  procedures: ['surgery', 'procedures'] as const,
  rooms: (facilityId: string) => ['surgery', 'rooms', facilityId] as const,
  staff: (facilityId: string) => ['surgery', 'staff', facilityId] as const,
  billing: (id: string) => ['surgery', 'billing', id] as const,
}

export function useSurgeryBoard(facilityId: string) {
  return useQuery({
    queryKey: surgeryKeys.board(facilityId),
    queryFn: () => service.getBoard(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

export function useSurgery(id: string) {
  return useQuery({ queryKey: surgeryKeys.detail(id), queryFn: () => service.getSurgery(id), enabled: id !== '' })
}

/** Où en est le forfait (non facturé, à payer, réglé). */
export function useSurgeryBilling(id: string) {
  return useQuery({ queryKey: surgeryKeys.billing(id), queryFn: () => service.getSurgeryBilling(id), enabled: id !== '' })
}

export function usePatientSurgeries(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: surgeryKeys.patient(patientId),
    queryFn: () => service.listForPatient(patientId),
    enabled: enabled && patientId !== '',
  })
}

/** Listes de référence : changent rarement. */
export function useProcedures() {
  return useQuery({ queryKey: surgeryKeys.procedures, queryFn: () => service.listProcedures(), staleTime: 3_600_000 })
}
export function useRooms(facilityId: string) {
  return useQuery({ queryKey: surgeryKeys.rooms(facilityId), queryFn: () => service.listRooms(facilityId),
                    enabled: facilityId !== '', staleTime: 3_600_000 })
}
export function useStaff(facilityId: string, enabled: boolean) {
  return useQuery({ queryKey: surgeryKeys.staff(facilityId), queryFn: () => service.listStaff(facilityId),
                    enabled: enabled && facilityId !== '', staleTime: 600_000 })
}

function useInvalidate() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: surgeryKeys.all })
}

export function useRequestSurgery() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (input: service.RequestInput) => service.requestSurgery(input), onSuccess: invalidate })
}

export function useScheduleSurgery(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (input: service.ScheduleInput) => service.scheduleSurgery(id, input), onSuccess: invalidate })
}

export function useCancelSurgery(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (reason: string) => service.cancelSurgery(id, reason), onSuccess: invalidate })
}

export function useRecordAssessment(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (input: service.AssessmentInput) => service.recordAssessment(id, input), onSuccess: invalidate })
}

export function useStartSurgery(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (at?: string) => service.startSurgery(id, at), onSuccess: invalidate })
}

export function useCompleteSafetyCheck(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { phase: SafetyPhase; items: Record<string, string>; notes: string; at?: string }) =>
      service.completeSafetyCheck(id, v.phase, v.items, v.notes, v.at),
    onSuccess: invalidate,
  })
}

export function useRecordTime(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { event: TimeEvent; at?: string; destination?: Destination }) =>
      service.recordTime(id, v.event, v.at, v.destination),
    onSuccess: invalidate,
  })
}

export function useCorrectDeath(id: string) {
  const invalidate = useInvalidate()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { reason: string; destination: Destination }) => service.correctDeath(id, v.reason, v.destination),
    // Le dossier du patient change aussi : il redevient actif.
    onSuccess: () => Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['patients'] })]),
  })
}

export function useAbortSurgery(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { reason: string; destination: Destination; at?: string }) =>
      service.abortSurgery(id, v.reason, v.destination, v.at),
    onSuccess: invalidate,
  })
}

/**
 * Enregistrement d'un brouillon : on met à jour le cache sans relire la base, pour que le
 * formulaire en cours de saisie ne soit pas écrasé et qu'un retour sur la page reparte de
 * la dernière version enregistrée.
 */
export function useSaveAnesthesiaRecord(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { expectedUpdatedAt: string; input: service.AnesthesiaInput }) =>
      service.saveAnesthesiaRecord(id, v.expectedUpdatedAt, v.input),
    // Une relecture déjà partie ne doit pas remettre l'ancienne version dans le cache.
    onMutate: () => queryClient.cancelQueries({ queryKey: surgeryKeys.detail(id) }),
    onSuccess: (saved) => queryClient.setQueryData<SurgeryDetail | null>(surgeryKeys.detail(id),
      (old) => old && { ...old, anesthesiaRecord: saved }),
  })
}

export function useSignAnesthesiaRecord(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (expectedUpdatedAt: string) => service.signAnesthesiaRecord(id, expectedUpdatedAt),
                       onSuccess: invalidate })
}

export function useSaveOperativeReport(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (v: { expectedUpdatedAt: string | null; input: service.ReportInput }) =>
      service.saveOperativeReport(id, v.expectedUpdatedAt, v.input),
    onMutate: () => queryClient.cancelQueries({ queryKey: surgeryKeys.detail(id) }),
    onSuccess: (saved) => queryClient.setQueryData<SurgeryDetail | null>(surgeryKeys.detail(id),
      (old) => old && { ...old, operativeReport: saved }),
  })
}

export function useSignOperativeReport(id: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (expectedUpdatedAt: string) => service.signOperativeReport(id, expectedUpdatedAt),
                       onSuccess: invalidate })
}

export function useAddSurgeryAddendum(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { document: 'OPERATIVE_REPORT' | 'ANESTHESIA_RECORD'; content: string }) =>
      service.addAddendum(id, v.document, v.content),
    onSuccess: invalidate,
  })
}
