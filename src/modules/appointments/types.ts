import type { Database } from '@/core/supabase/database.types'

type Functions = Database['public']['Functions']
export type AppointmentRow = Database['public']['Tables']['appointments']['Row']

export type AppointmentStatus =
  | 'SCHEDULED' | 'CONFIRMED' | 'ARRIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'NO_SHOW' | 'CANCELLED' | 'RESCHEDULED'
export type AppointmentType = 'CONSULTATION' | 'FOLLOW_UP' | 'ANTENATAL'
export type CancelOrigin = 'PATIENT' | 'CLINIC'
/** Points que la base demande de confirmer avant de donner un rendez-vous. */
export type ConfirmCode = 'OUTSIDE_HOURS' | 'SLOT_TAKEN' | 'SAME_DAY'

type ListRow = Functions['list_appointments']['Returns'][number]
type NullableListColumns =
  | 'notes' | 'phone' | 'confirmed_at' | 'arrived_at' | 'encounter_id' | 'cancel_origin' | 'cancel_reason' | 'cancelled_at'
  | 'rescheduled_from_id' | 'previous_starts_at' | 'replaced_by_id' | 'replaced_starts_at' | 'seen_by_name' | 'created_by_name'
  | 'last_call_at'
/** Un rendez-vous tel que l'agenda le montre (les types générés marquent toutes les colonnes comme remplies). */
export type Appointment = Omit<ListRow, NullableListColumns | 'status' | 'appointment_type'> & {
  [K in NullableListColumns]: ListRow[K] | null
} & { status: AppointmentStatus; appointment_type: AppointmentType }

type PractitionerRow = Functions['bookable_practitioners']['Returns'][number]
type NullablePractitionerColumns = 'agenda_id' | 'service_id' | 'service_name' | 'slot_minutes' | 'updated_at'
export interface OpeningHours { weekday: number; start: string; end: string }
export type Practitioner = Omit<PractitionerRow, NullablePractitionerColumns | 'hours'> & {
  [K in NullablePractitionerColumns]: PractitionerRow[K] | null
} & { hours: OpeningHours[] }

export type FollowUp = Omit<Functions['follow_ups_to_book']['Returns'][number], 'phone'> & { phone: string | null }
export type Absence = Pick<Database['public']['Tables']['practitioner_absences']['Row'], 'id' | 'starts_at' | 'ends_at' | 'reason'>

export type Slot = Functions['appointment_slots']['Returns'][number]

export interface AppointmentFilter {
  from?: string
  to?: string
  practitionerId?: string
  patientId?: string
  appointmentId?: string
}

type SettingsRow = Functions['get_reminder_settings']['Returns'][number]
type NullableSettingsColumns = 'updated_at' | 'facility_phone' | 'last_sent_at' | 'problem'
export type ReminderSettings = Omit<SettingsRow, NullableSettingsColumns> & { [K in NullableSettingsColumns]: SettingsRow[K] | null }

export interface ReminderState {
  appointment_id: string
  /** Pourquoi aucun message n'est parti ; null quand il y en a un. */
  plan: 'OFF' | 'NONE' | 'ASK' | 'REFUSED' | 'BAD_PHONE' | 'SHARED' | 'LATE' | 'BROKEN' | 'PLANNED' | null
  channel: 'WHATSAPP' | 'SMS' | null
  status: 'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | null
  status_at: string | null
}

export interface Consent {
  /** Null : à demander (jamais demandé, ou le numéro a changé). */
  accepts: boolean | null
  /** Le patient a répondu STOP à un message. */
  stopped_at: string | null
  phone_ok: boolean
}
