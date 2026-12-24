import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type {
  Absence, Appointment, AppointmentFilter, AppointmentRow, AppointmentType, CancelOrigin, ConfirmCode, FollowUp, OpeningHours, Practitioner, Slot,
} from '../types'

/** Praticiens qui reçoivent sur rendez-vous, avec leurs horaires. */
export async function listPractitioners(facilityId: string): Promise<Practitioner[]> {
  const { data, error } = await getSupabase().rpc('bookable_practitioners', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as unknown as Practitioner[]
}

/** Créneaux d'un praticien, du premier au dernier jour (AAAA-MM-JJ), y compris pris ou pendant une absence. */
export async function listSlots(practitionerId: string, facilityId: string, from: string, to: string): Promise<Slot[]> {
  const { data, error } = await getSupabase().rpc('appointment_slots', {
    p_practitioner_id: practitionerId, p_facility_id: facilityId, p_from: from, p_to: to,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function listAppointments(facilityId: string, filter: AppointmentFilter): Promise<Appointment[]> {
  const { data, error } = await getSupabase().rpc('list_appointments', {
    p_facility_id: facilityId,
    p_from: filter.from,
    p_to: filter.to,
    p_practitioner_id: filter.practitionerId,
    p_patient_id: filter.patientId,
    p_appointment_id: filter.appointmentId,
  })
  if (error) throw toServiceError(error)
  return data as unknown as Appointment[]
}

export interface BookInput {
  facilityId: string
  patientId: string
  practitionerId: string
  startsAt: string
  durationMinutes: number | null
  type: AppointmentType
  reason: string
  notes: string
  confirmed: ConfirmCode[]
  /** Un double envoi (double clic, réseau) rend le même rendez-vous. */
  requestId: string
}

export async function bookAppointment(input: BookInput): Promise<AppointmentRow> {
  const { data, error } = await getSupabase().rpc('book_appointment', {
    p_facility_id: input.facilityId,
    p_patient_id: input.patientId,
    p_practitioner_id: input.practitionerId,
    p_starts_at: input.startsAt,
    p_reason: input.reason.trim(),
    p_type: input.type,
    p_duration_minutes: input.durationMinutes ?? undefined,
    p_notes: input.notes.trim() || undefined,
    p_confirmed: input.confirmed,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Rendez-vous visé et version lue à l'écran (refus si quelqu'un l'a changé entre-temps). */
export interface Target {
  id: string
  updatedAt: string
}

export interface RescheduleInput extends Target {
  practitionerId: string
  startsAt: string
  durationMinutes: number | null
  confirmed: ConfirmCode[]
  requestId: string
}

export async function rescheduleAppointment(input: RescheduleInput): Promise<AppointmentRow> {
  const { data, error } = await getSupabase().rpc('reschedule_appointment', {
    p_appointment_id: input.id,
    p_expected_updated_at: input.updatedAt,
    p_practitioner_id: input.practitionerId,
    p_starts_at: input.startsAt,
    p_duration_minutes: input.durationMinutes ?? undefined,
    p_confirmed: input.confirmed,
    p_request_id: input.requestId,
  })
  if (error) throw toServiceError(error)
  return data
}

export async function updateAppointment(input: Target & { type: AppointmentType; reason: string; notes: string }): Promise<void> {
  const { error } = await getSupabase().rpc('update_appointment', {
    p_appointment_id: input.id, p_expected_updated_at: input.updatedAt, p_type: input.type,
    p_reason: input.reason.trim(), p_notes: input.notes.trim() || undefined,
  })
  if (error) throw toServiceError(error)
}

/** Le patient a dit qu'il viendra (confirmed faux : confirmation notée par erreur). */
export async function confirmAppointment(input: Target & { confirmed: boolean }): Promise<void> {
  const { error } = await getSupabase().rpc('confirm_appointment', {
    p_appointment_id: input.id, p_expected_updated_at: input.updatedAt, p_confirmed: input.confirmed,
  })
  if (error) throw toServiceError(error)
}

export async function cancelAppointment(input: Target & { origin: CancelOrigin; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_appointment', {
    p_appointment_id: input.id, p_expected_updated_at: input.updatedAt, p_origin: input.origin, p_reason: input.reason.trim(),
  })
  if (error) throw toServiceError(error)
}

export async function markNoShow(input: Target): Promise<void> {
  const { error } = await getSupabase().rpc('mark_appointment_no_show', {
    p_appointment_id: input.id, p_expected_updated_at: input.updatedAt,
  })
  if (error) throw toServiceError(error)
}

/** L'accueil a appelé, sans réponse. */
export async function recordUnansweredCall(input: Target): Promise<void> {
  const { error } = await getSupabase().rpc('record_unanswered_call', {
    p_appointment_id: input.id, p_expected_updated_at: input.updatedAt,
  })
  if (error) throw toServiceError(error)
}

/** Téléphone et adresse de l'établissement, pour le bulletin. */
export async function getFacilityContact(facilityId: string): Promise<{ phone: string | null; address: string | null } | null> {
  const { data, error } = await getSupabase().from('facilities').select('phone, address').eq('id', facilityId).maybeSingle()
  if (error) throw toServiceError(error)
  return data
}

/** Le patient est arrivé : sa venue s'ouvre et il entre dans la première file. */
export async function checkIn(input: Target): Promise<void> {
  const { error } = await getSupabase().rpc('check_in_appointment', {
    p_appointment_id: input.id, p_expected_updated_at: input.updatedAt,
  })
  if (error) throw toServiceError(error)
}

/** Contrôles demandés par un praticien et pas encore programmés. */
export async function listFollowUps(facilityId: string): Promise<FollowUp[]> {
  const { data, error } = await getSupabase().rpc('follow_ups_to_book', { p_facility_id: facilityId })
  if (error) throw toServiceError(error)
  return data as FollowUp[]
}

/** Services où un praticien peut recevoir. */
export async function listServices(facilityId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await getSupabase().from('services').select('id, name').eq('facility_id', facilityId)
    .eq('is_active', true).in('service_type', ['MEDICAL', 'SURGICAL']).order('name')
  if (error) throw toServiceError(error)
  return data
}

export interface AgendaInput {
  practitionerId: string
  facilityId: string
  serviceId: string
  slotMinutes: number
  hours: OpeningHours[]
  /** Version lue ; null pour un premier réglage. */
  updatedAt: string | null
  /** Faux : agenda fermé, plus aucun rendez-vous n'y est donné. */
  active: boolean
}

export async function saveAgenda(input: AgendaInput): Promise<{ id: string; updated_at: string }> {
  const { data, error } = await getSupabase().rpc('save_practitioner_agenda', {
    p_practitioner_id: input.practitionerId, p_facility_id: input.facilityId, p_service_id: input.serviceId,
    p_slot_minutes: input.slotMinutes, p_hours: input.hours as never, p_expected_updated_at: input.updatedAt ?? undefined,
    p_is_active: input.active,
  })
  if (error) throw toServiceError(error)
  return data
}

/** Absences en cours ou à venir. */
export async function listAbsences(practitionerId: string, facilityId: string): Promise<Absence[]> {
  const { data, error } = await getSupabase().from('practitioner_absences').select('id, starts_at, ends_at, reason')
    .eq('practitioner_id', practitionerId).eq('facility_id', facilityId).eq('status', 'ACTIVE')
    .gt('ends_at', new Date().toISOString()).order('starts_at')
  if (error) throw toServiceError(error)
  return data
}

export async function addAbsence(input: { practitionerId: string; facilityId: string; startsAt: string; endsAt: string; reason: string }): Promise<void> {
  const { error } = await getSupabase().rpc('add_practitioner_absence', {
    p_practitioner_id: input.practitionerId, p_facility_id: input.facilityId, p_starts_at: input.startsAt, p_ends_at: input.endsAt,
    p_reason: input.reason.trim() || undefined,
  })
  if (error) throw toServiceError(error)
}

export async function cancelAbsence(absenceId: string): Promise<void> {
  const { error } = await getSupabase().rpc('cancel_practitioner_absence', { p_absence_id: absenceId })
  if (error) throw toServiceError(error)
}
