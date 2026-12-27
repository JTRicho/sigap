import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/maternityService'
import type { AddendumDocument, CancelType, CloseOutcome, EndType, StaffPermission } from '../types'

export const maternityKeys = {
  all: ['maternity'] as const,
  board: (facilityId: string) => ['maternity', 'board', facilityId] as const,
  pregnancy: (id: string) => ['maternity', 'pregnancy', id] as const,
  delivery: (id: string) => ['maternity', 'delivery', id] as const,
  patient: (patientId: string) => ['maternity', 'patient', patientId] as const,
  ongoing: (patientId: string) => ['maternity', 'ongoing', patientId] as const,
  elsewhere: (patientId: string, facilityId: string) => ['maternity', 'elsewhere', patientId, facilityId] as const,
  rooms: (facilityId: string) => ['maternity', 'rooms', facilityId] as const,
  staff: (facilityId: string, permission: string) => ['maternity', 'staff', facilityId, permission] as const,
  billing: (deliveryId: string) => ['maternity', 'billing', deliveryId] as const,
  caesareans: (deliveryId: string) => ['maternity', 'caesareans', deliveryId] as const,
}

export function useMaternityBoard(facilityId: string) {
  return useQuery({
    queryKey: maternityKeys.board(facilityId),
    queryFn: () => service.getBoard(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}

export function usePregnancy(id: string) {
  return useQuery({ queryKey: maternityKeys.pregnancy(id), queryFn: () => service.getPregnancy(id), enabled: id !== '' })
}

export function useDelivery(id: string) {
  return useQuery({ queryKey: maternityKeys.delivery(id), queryFn: () => service.getDelivery(id), enabled: id !== '' })
}

export function usePatientMaternity(patientId: string, enabled: boolean) {
  return useQuery({
    queryKey: maternityKeys.patient(patientId),
    queryFn: () => service.getPatientMaternity(patientId),
    enabled: enabled && patientId !== '',
  })
}

export function useOngoingPregnancy(patientId: string) {
  return useQuery({
    queryKey: maternityKeys.ongoing(patientId),
    queryFn: () => service.getOngoingPregnancy(patientId),
    enabled: patientId !== '',
  })
}

/** Admission : grossesse suivie sur un autre site de la clinique (son dossier passera ici). */
export function usePregnancyElsewhere(patientId: string, facilityId: string) {
  return useQuery({
    queryKey: maternityKeys.elsewhere(patientId, facilityId),
    queryFn: () => service.getPregnancyElsewhere(patientId, facilityId),
    enabled: patientId !== '' && facilityId !== '',
  })
}

/** Listes de référence : changent rarement. */
export function useDeliveryRooms(facilityId: string) {
  return useQuery({ queryKey: maternityKeys.rooms(facilityId), queryFn: () => service.listRooms(facilityId),
                    enabled: facilityId !== '', staleTime: 3_600_000 })
}
export function useMaternityStaff(facilityId: string, permission: StaffPermission, enabled = true) {
  return useQuery({ queryKey: maternityKeys.staff(facilityId, permission),
                    queryFn: () => service.listStaff(facilityId, permission),
                    enabled: enabled && facilityId !== '', staleTime: 600_000 })
}
export function useDeliveryBilling(deliveryId: string, enabled: boolean) {
  return useQuery({ queryKey: maternityKeys.billing(deliveryId), queryFn: () => service.getDeliveryBilling(deliveryId),
                    enabled: enabled && deliveryId !== '' })
}
export function useCaesareans(deliveryId: string, enabled: boolean) {
  return useQuery({ queryKey: maternityKeys.caesareans(deliveryId), queryFn: () => service.listCaesareans(deliveryId),
                    enabled: enabled && deliveryId !== '' })
}

/** Après une écriture : tout le module est rechargé, ainsi que la fiche patient et la file (nouveau-né, décès, passage). */
function useInvalidate() {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: maternityKeys.all }),
    queryClient.invalidateQueries({ queryKey: ['patients'] }),
    queryClient.invalidateQueries({ queryKey: ['queue'] }),
    queryClient.invalidateQueries({ queryKey: ['billing', 'encounter'] }),
  ])
}

export function useRegisterPregnancy() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { patientId: string; facilityId: string; input: service.PregnancyInput }) =>
      service.registerPregnancy(v.patientId, v.facilityId, v.input),
    onSuccess: invalidate,
  })
}

export function useUpdatePregnancy(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { version: string; input: service.PregnancyInput }) => service.updatePregnancy(id, v.version, v.input),
    onSuccess: invalidate,
  })
}

export function useRecordScreening(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { version: string; input: service.ScreeningInput }) => service.recordScreening(id, v.version, v.input),
    onSuccess: invalidate,
  })
}

export function useClosePregnancy(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { outcome: CloseOutcome; reason: string; endType: EndType | null }) =>
      service.closePregnancy(id, v.outcome, v.reason, v.endType),
    onSuccess: invalidate,
  })
}

export function useRecordVisit(pregnancyId: string) {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (input: service.VisitInput) => service.recordVisit(pregnancyId, input), onSuccess: invalidate })
}

export function useCompleteTicket() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (ticketId: string) => service.completeTicket(ticketId), onSuccess: invalidate })
}

export function useAdmitForDelivery() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { patientId: string; facilityId: string; input: service.AdmissionInput }) =>
      service.admitForDelivery(v.patientId, v.facilityId, v.input),
    onSuccess: invalidate,
  })
}

export function useUpdateLabor(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { version: string; input: service.LaborInput }) => service.updateLabor(id, v.version, v.input),
    onSuccess: invalidate,
  })
}

export function useCancelAdmission(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { type: CancelType; reason: string }) => service.cancelAdmission(id, v.type, v.reason),
    onSuccess: invalidate,
  })
}

export function useRecordDelivery(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { version: string; input: service.DeliveryInput }) => service.recordDelivery(id, v.version, v.input),
    onSuccess: invalidate,
  })
}

export function useCorrectDeath(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { version: string; reason: string; outcome: string; newbornId?: string }) => service.correctDeath(id, v),
    onSuccess: invalidate,
  })
}

export function useDischargeDelivery(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { version: string; input: service.DischargeInput }) => service.dischargeDelivery(id, v.version, v.input),
    onSuccess: invalidate,
  })
}

export function useCorrectDeliveryMode(id: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { version: string; mode: 'VAGINAL' | 'ASSISTED'; reason: string }) =>
      service.correctDeliveryMode(id, v.version, v.mode, v.reason),
    onSuccess: invalidate,
  })
}

export function useAddMaternityAddendum() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (v: { document: AddendumDocument; documentId: string; content: string }) =>
      service.addAddendum(v.document, v.documentId, v.content),
    onSuccess: invalidate,
  })
}
