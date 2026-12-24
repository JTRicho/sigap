import { todayIso } from '@/core/format/dates'
import type { AppointmentType } from '../types'

export function appointmentPath(id: string, backTo?: string): string {
  return backTo ? `/rendez-vous/${id}?retour=${encodeURIComponent(backTo)}` : `/rendez-vous/${id}`
}

interface BookingOptions {
  patientId?: string
  practitionerId?: string
  type?: AppointmentType
  day?: string
  backTo?: string
}

/** Écran « Donner un rendez-vous », avec ce qui est déjà connu. */
export function bookingPath({ patientId, practitionerId, type, day, backTo }: BookingOptions = {}): string {
  const params = new URLSearchParams()
  if (patientId) params.set('patient', patientId)
  if (practitionerId) params.set('praticien', practitionerId)
  if (type) params.set('type', type)
  if (day) params.set('jour', day)
  if (backTo) params.set('retour', backTo)
  const query = params.toString()
  return query ? `/rendez-vous/nouveau?${query}` : '/rendez-vous/nouveau'
}

/** Semaine d'un praticien autour d'une date (ou d'aujourd'hui si elle est passée). */
export function agendaPath(practitionerId: string, timestamp: string): string {
  const day = todayIso(new Date(timestamp))
  return `/rendez-vous?vue=semaine&praticien=${practitionerId}&jour=${day < todayIso() ? todayIso() : day}`
}

export function slipPath(id: string): string {
  return `/rendez-vous/${id}/bulletin`
}

export function hoursPath(practitionerId: string): string {
  return `/rendez-vous/horaires/${practitionerId}`
}

export function reschedulePath(id: string, backTo?: string): string {
  return `/rendez-vous/${id}/deplacer${backTo ? `?retour=${encodeURIComponent(backTo)}` : ''}`
}
