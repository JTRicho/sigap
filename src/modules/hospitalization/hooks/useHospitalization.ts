import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/hospitalizationService'
import type { AdmissionOrigin, BedStatus, BedType } from '../types'

export const hospitalizationKeys = {
  all: ['hospitalization'] as const,
  board: (facilityId: string) => ['hospitalization', 'board', facilityId] as const,
  waiting: (facilityId: string) => ['hospitalization', 'waiting', facilityId] as const,
  detail: (id: string) => ['hospitalization', 'detail', id] as const,
  record: (id: string) => ['hospitalization', 'record', id] as const,
  orders: (id: string) => ['hospitalization', 'orders', id] as const,
  unlinked: (id: string) => ['hospitalization', 'unlinked', id] as const,
  plan: (facilityId: string, period: string, scope: object) => ['hospitalization', 'plan', facilityId, period, scope] as const,
  patient: (patientId: string) => ['hospitalization', 'patient', patientId] as const,
  doctors: (facilityId: string) => ['hospitalization', 'doctors', facilityId] as const,
  billing: (id: string) => ['hospitalization', 'billing', id] as const,
  rooms: (facilityId: string) => ['hospitalization', 'rooms', facilityId] as const,
  careServices: (facilityId: string) => ['hospitalization', 'care-services', facilityId] as const,
  services: (facilityId: string) => ['hospitalization', 'services', facilityId] as const,
}

/** Tableau des lits, relu toutes les 30 secondes (plusieurs personnes y travaillent). */
export function useBedBoard(facilityId: string) {
  return useQuery({
    queryKey: hospitalizationKeys.board(facilityId),
    queryFn: () => service.getBedBoard(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 30_000,
  })
}

export function useWaiting(facilityId: string) {
  return useQuery({
    queryKey: hospitalizationKeys.waiting(facilityId),
    queryFn: () => service.getWaiting(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 30_000,
  })
}

/** Relu chaque minute : allergies, lit ou sortie peuvent changer pendant que l'écran est ouvert. */
export function useAdmission(id: string) {
  return useQuery({
    queryKey: hospitalizationKeys.detail(id),
    queryFn: () => service.getAdmission(id),
    enabled: id !== '',
    refetchInterval: 60_000,
  })
}

export function usePatientAdmissions(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: hospitalizationKeys.patient(patientId),
    queryFn: () => service.listForPatient(patientId),
    enabled: enabled && patientId !== '',
  })
}

export function useDoctors(facilityId: string) {
  return useQuery({ queryKey: hospitalizationKeys.doctors(facilityId), queryFn: () => service.listDoctors(facilityId),
                    enabled: facilityId !== '', staleTime: 600_000 })
}

export function useWardServices(facilityId: string) {
  return useQuery({ queryKey: hospitalizationKeys.services(facilityId), queryFn: () => service.listServices(facilityId),
                    enabled: facilityId !== '', staleTime: 600_000 })
}

/**
 * Toute écriture périme les écrans du module, réussie ou non (après un refus, l'écran montre l'état réel).
 * On n'attend pas la relecture : l'écran qui a écrit change de page tout de suite.
 * « always » : sans réseau, l'écriture échoue tout de suite, au lieu de partir plus tard avec une heure fausse.
 */
export function useWrite<V, R>(mutationFn: (v: V) => Promise<R>) {
  const queryClient = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: (v: V) => mutationFn(v),
    onSettled: () => { void queryClient.invalidateQueries({ queryKey: hospitalizationKeys.all }) },
  })
}

export function useRequestAdmission() {
  return useWrite((input: service.AdmissionFields & AdmissionOrigin & { patientId: string; facilityId: string }) =>
    service.requestAdmission(input))
}
export function useUpdateAdmission() {
  return useWrite((v: { admission: service.Versioned; input: service.AdmissionFields }) =>
    service.updateAdmission(v.admission, v.input))
}
export function useReserveBed() {
  return useWrite((v: { admission: service.Versioned; bedId: string | null }) => service.reserveBed(v.admission, v.bedId))
}
export function useAdmitPatient() {
  return useWrite((v: { admission: service.Versioned; bedId: string; at?: string }) =>
    service.admitPatient(v.admission, v.bedId, v.at))
}
export function useTransferPatient() {
  return useWrite((v: { admission: service.Versioned; bedId: string; reason: string; at?: string }) =>
    service.transferPatient(v.admission, v.bedId, v.reason, v.at))
}
export function useCancelAdmission() {
  return useWrite((v: { admission: service.Versioned; reason: string }) => service.cancelAdmission(v.admission, v.reason))
}
export function useUndoAdmission() {
  return useWrite((v: { admission: service.Versioned; reason: string }) => service.undoAdmission(v.admission, v.reason))
}
export function useSetBedStatus() {
  return useWrite((v: { bed: service.Versioned; status: BedStatus; reason: string }) =>
    service.setBedStatus(v.bed, v.status, v.reason))
}

export function useStayBilling(admissionId: string) {
  return useQuery({
    queryKey: hospitalizationKeys.billing(admissionId), queryFn: () => service.getStayBilling(admissionId), refetchInterval: 60_000,
  })
}

export function useRooms(facilityId: string) {
  return useQuery({ queryKey: hospitalizationKeys.rooms(facilityId), queryFn: () => service.listRooms(facilityId), enabled: facilityId !== '' })
}
export function useCareServices(facilityId: string) {
  return useQuery({ queryKey: hospitalizationKeys.careServices(facilityId), queryFn: () => service.listCareServices(facilityId),
                    enabled: facilityId !== '' })
}
export function useSaveRoom() {
  return useWrite((v: { room: service.Versioned | null; input: service.RoomInput }) => service.saveRoom(v.room, v.input))
}
export function useSaveBed() {
  return useWrite((v: { bed: service.Versioned | null; input: { roomId: string; code: string; bedType: BedType } }) => service.saveBed(v.bed, v.input))
}
