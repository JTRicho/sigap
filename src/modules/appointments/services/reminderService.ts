import { toServiceError } from '@/core/data/serviceError'
import { getSupabase } from '@/core/supabase/client'
import type { Consent, ReminderSettings, ReminderState } from '../types'

/** Réglage des rappels automatiques et état de l'envoi. */
export async function getReminderSettings(facilityId: string): Promise<ReminderSettings> {
  const { data, error } = await getSupabase().rpc('get_reminder_settings', { p_facility_id: facilityId }).single()
  if (error) throw toServiceError(error)
  return data as ReminderSettings
}

export interface SaveSettingsInput {
  facilityId: string
  isEnabled: boolean
  /** HH:MM */
  sendFrom: string
  /** Null : numéro pas modifié à l'écran. */
  phone: string | null
  updatedAt: string | null
}

export async function saveReminderSettings(input: SaveSettingsInput): Promise<void> {
  const { error } = await getSupabase().rpc('save_reminder_settings', {
    p_facility_id: input.facilityId, p_is_enabled: input.isEnabled, p_send_from: input.sendFrom,
    p_phone: input.phone as string, p_expected_updated_at: input.updatedAt ?? undefined,
  })
  if (error) throw toServiceError(error)
}

/** Rappel parti, prévu, ou raison de son absence, pour les rendez-vous d'une période (AAAA-MM-JJ). */
export async function listReminders(facilityId: string, from: string, to: string): Promise<ReminderState[]> {
  const { data, error } = await getSupabase().rpc('list_appointment_reminders', { p_facility_id: facilityId, p_from: from, p_to: to })
  if (error) throw toServiceError(error)
  return data as unknown as ReminderState[]
}

export async function getReminderConsent(patientId: string): Promise<Consent> {
  const { data, error } = await getSupabase().rpc('get_reminder_consent', { p_patient_id: patientId }).single()
  if (error) throw toServiceError(error)
  return data as Consent
}

export interface ConsentInput {
  patientId: string
  accepts: boolean
  /** Le patient redemande lui-même les messages après avoir répondu STOP. */
  confirmed: boolean
}
export async function setReminderConsent(input: ConsentInput): Promise<void> {
  const { error } = await getSupabase().rpc('set_reminder_consent', {
    p_patient_id: input.patientId, p_accepts: input.accepts, p_confirmed: input.confirmed,
  })
  if (error) throw toServiceError(error)
}
