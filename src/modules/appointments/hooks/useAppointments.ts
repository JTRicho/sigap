import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as service from '../services/appointmentService'
import * as reminders from '../services/reminderService'
import type { AppointmentFilter } from '../types'

export const appointmentKeys = {
  all: ['appointments'] as const,
  practitioners: (facilityId: string) => ['appointments', 'practitioners', facilityId] as const,
  slots: (practitionerId: string, facilityId: string, from: string, to: string) =>
    ['appointments', 'slots', practitionerId, facilityId, from, to] as const,
  list: (facilityId: string, filter: AppointmentFilter) => ['appointments', 'list', facilityId, filter] as const,
}

/** fresh : toujours relire en ouvrant l'écran (réglage des horaires). */
export function usePractitioners(facilityId: string, fresh = false) {
  return useQuery({
    queryKey: appointmentKeys.practitioners(facilityId),
    queryFn: () => service.listPractitioners(facilityId),
    enabled: facilityId !== '',
    refetchOnMount: fresh ? 'always' : true,
  })
}
export function useFacilityContact(facilityId: string) {
  return useQuery({ queryKey: [...appointmentKeys.all, 'contact', facilityId], queryFn: () => service.getFacilityContact(facilityId), enabled: facilityId !== '' })
}

/** Créneaux d'une semaine, relus toutes les minutes (un collègue réserve en même temps). */
export function useSlots(practitionerId: string, facilityId: string, from: string, to: string) {
  return useQuery({
    queryKey: appointmentKeys.slots(practitionerId, facilityId, from, to),
    queryFn: () => service.listSlots(practitionerId, facilityId, from, to),
    enabled: practitionerId !== '' && facilityId !== '',
    refetchInterval: 60_000,
  })
}

/** Rendez-vous d'une période, d'un patient ou un seul ; relus toutes les 30 secondes. */
export function useAppointments(facilityId: string, filter: AppointmentFilter, enabled = true) {
  return useQuery({
    queryKey: appointmentKeys.list(facilityId, filter),
    queryFn: () => service.listAppointments(facilityId, filter),
    enabled: enabled && facilityId !== '',
    refetchInterval: 30_000,
  })
}

export function useFollowUps(facilityId: string) {
  return useQuery({
    queryKey: [...appointmentKeys.all, 'follow-ups', facilityId],
    queryFn: () => service.listFollowUps(facilityId),
    enabled: facilityId !== '',
    refetchInterval: 60_000,
  })
}
export function useAgendaServices(facilityId: string) {
  return useQuery({ queryKey: [...appointmentKeys.all, 'services', facilityId], queryFn: () => service.listServices(facilityId), enabled: facilityId !== '' })
}
export function useAbsences(practitionerId: string, facilityId: string) {
  return useQuery({
    queryKey: [...appointmentKeys.all, 'absences', practitionerId, facilityId],
    queryFn: () => service.listAbsences(practitionerId, facilityId),
    enabled: practitionerId !== '' && facilityId !== '',
  })
}

/** Réglages des rappels ; toujours relus en ouvrant l'écran qui les modifie. */
export function useReminderSettings(facilityId: string, fresh = false) {
  return useQuery({
    queryKey: [...appointmentKeys.all, 'reminder-settings', facilityId],
    queryFn: () => reminders.getReminderSettings(facilityId),
    enabled: facilityId !== '',
    refetchOnMount: fresh ? 'always' : true,
    refetchInterval: 60_000,
  })
}
export function useReminders(facilityId: string, from: string, to: string) {
  return useQuery({
    queryKey: [...appointmentKeys.all, 'reminders', facilityId, from, to],
    queryFn: () => reminders.listReminders(facilityId, from, to),
    enabled: facilityId !== '' && from !== '',
    refetchInterval: 60_000,
  })
}
/** Relu toutes les minutes : le patient peut répondre STOP à tout moment. */
export function useReminderConsent(patientId: string) {
  return useQuery({
    queryKey: [...appointmentKeys.all, 'reminder-consent', patientId],
    queryFn: () => reminders.getReminderConsent(patientId),
    enabled: patientId !== '',
    refetchOnMount: 'always',
    refetchInterval: 60_000,
  })
}

/** Après un refus aussi, on relit : l'écran montre l'état réel. L'arrivée change aussi la file d'attente. */
function useAppointmentMutation<T, R>(fn: (input: T) => Promise<R>) {
  const queryClient = useQueryClient()
  return useMutation({
    // Hors ligne : échouer tout de suite plutôt que d'envoyer plus tard, à l'insu de l'utilisateur.
    networkMode: 'always',
    mutationFn: fn,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: appointmentKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['queue'] }),
      ]),
  })
}

export function useBookAppointment() {
  return useAppointmentMutation(service.bookAppointment)
}
export function useRescheduleAppointment() {
  return useAppointmentMutation(service.rescheduleAppointment)
}
export function useUpdateAppointment() {
  return useAppointmentMutation(service.updateAppointment)
}
export function useConfirmAppointment() {
  return useAppointmentMutation(service.confirmAppointment)
}
export function useCancelAppointment() {
  return useAppointmentMutation(service.cancelAppointment)
}
export function useMarkNoShow() {
  return useAppointmentMutation(service.markNoShow)
}
export function useUnansweredCall() {
  return useAppointmentMutation(service.recordUnansweredCall)
}
export function useCheckIn() {
  return useAppointmentMutation(service.checkIn)
}
export function useSaveAgenda() {
  return useAppointmentMutation(service.saveAgenda)
}
export function useAddAbsence() {
  return useAppointmentMutation(service.addAbsence)
}
export function useCancelAbsence() {
  return useAppointmentMutation(service.cancelAbsence)
}
export function useSaveReminderSettings() {
  return useAppointmentMutation(reminders.saveReminderSettings)
}
export function useSetReminderConsent() {
  return useAppointmentMutation(reminders.setReminderConsent)
}
