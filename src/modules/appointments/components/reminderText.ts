import { formatFullDayTime } from '@/core/format/dates'
import type { AppointmentStatus, ReminderState } from '../types'

const CHANNELS = { WHATSAPP: 'WhatsApp', SMS: 'SMS' }

/** Ce que l'accueil doit savoir du rappel automatique ; null s'il n'y a rien à dire. */
export function reminderText(r: ReminderState | undefined, status: AppointmentStatus): string | null {
  if (!r) return null
  const upcoming = status === 'SCHEDULED' || status === 'CONFIRMED'
  if (r.status && r.channel) {
    const at = r.status_at ? ` (${formatFullDayTime(r.status_at)})` : ''
    const by = CHANNELS[r.channel]
    if (r.status !== 'FAILED' && (status === 'CANCELLED' || status === 'RESCHEDULED')) {
      return `Un rappel ${by} était parti pour cette date${at} : vérifiez que le patient sait qu’elle a changé`
    }
    switch (r.status) {
      case 'READ': return `Rappel ${by} lu sur le téléphone${at}`
      case 'DELIVERED': return `Rappel ${by} arrivé sur le téléphone${at}`
      case 'SENT': return `Rappel ${by} envoyé, pas encore arrivé${at}`
      case 'SENDING': return `Rappel ${by} sans nouvelle${upcoming ? ' : appelez le patient' : ''}${at}`
      case 'FAILED': return `Rappel ${by} pas arrivé${upcoming ? ' : appelez le patient' : ''}${at}`
    }
  }
  if (!upcoming) return null
  switch (r.plan) {
    case 'ASK': return 'Pas de rappel automatique : accord à demander au patient'
    case 'REFUSED': return 'Pas de rappel automatique : le patient n’en veut pas'
    case 'BAD_PHONE': return 'Pas de rappel automatique : il faut un numéro du Bénin dans la fiche'
    case 'LATE': return 'Pas de rappel automatique, il est trop tard : appelez le patient'
    case 'BROKEN': return 'Rappels automatiques en panne : appelez le patient'
    case 'PLANNED': return 'Rappel automatique prévu la veille'
    default: return null
  }
}
