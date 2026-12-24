import { formatFullDayTime } from '@/core/format/dates'
import type { ReminderState } from '../types'

const CHANNELS = { WHATSAPP: 'WhatsApp', SMS: 'SMS' }

/** Où en est le rappel automatique d'un rendez-vous à venir ; null s'il n'y a rien à dire. */
export function reminderText(r: ReminderState | undefined, enabled: boolean): string | null {
  if (!r) return null
  if (r.status && r.channel) {
    const at = r.status_at ? ` (${formatFullDayTime(r.status_at)})` : ''
    const by = CHANNELS[r.channel]
    switch (r.status) {
      case 'READ': return `Rappel ${by} lu par le patient${at}`
      case 'DELIVERED': return `Rappel ${by} arrivé sur le téléphone${at}`
      case 'SENT': return `Rappel ${by} envoyé, pas encore arrivé${at}`
      case 'SENDING': return `Rappel ${by} parti, sans nouvelle${at}`
      case 'FAILED': return `Rappel ${by} pas arrivé : appelez le patient${at}`
    }
  }
  if (!enabled) return null
  if (r.accepts === null) return 'Pas de rappel automatique : accord à demander au patient'
  if (!r.accepts) return 'Pas de rappel automatique : le patient a refusé'
  if (!r.phone_ok) return 'Pas de rappel automatique : numéro absent ou qui n’est pas un numéro du Bénin'
  return 'Rappel automatique prévu la veille'
}
