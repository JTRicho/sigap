import { DEMO_TIMEZONE } from '@/core/config/app'
import { ServiceError } from '@/core/data/serviceError'
import { formatAge, todayIso } from '@/core/format/dates'
import type { Appointment, AppointmentStatus, AppointmentType, ConfirmCode } from '../types'

export const TYPE_LABELS: Record<AppointmentType, string> = {
  CONSULTATION: 'Consultation',
  FOLLOW_UP: 'Contrôle',
  ANTENATAL: 'Consultation prénatale',
}

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  SCHEDULED: 'À confirmer',
  CONFIRMED: 'Confirmé',
  ARRIVED: 'Arrivé',
  IN_PROGRESS: 'En consultation',
  COMPLETED: 'Terminé',
  NO_SHOW: 'Absent',
  CANCELLED: 'Annulé',
  RESCHEDULED: 'Déplacé',
}

export const STATUS_STYLES: Record<AppointmentStatus, string> = {
  SCHEDULED: 'bg-amber-100 text-amber-900',
  CONFIRMED: 'bg-green-100 text-green-900',
  ARRIVED: 'bg-sky-100 text-sky-900',
  IN_PROGRESS: 'bg-sky-700 text-white',
  COMPLETED: 'bg-slate-200 text-slate-800',
  NO_SHOW: 'bg-red-100 text-red-900',
  CANCELLED: 'bg-slate-100 text-slate-600 line-through',
  RESCHEDULED: 'bg-slate-100 text-slate-600',
}

/** Rendez-vous que l'on attend encore. */
export function isUpcoming(a: Pick<Appointment, 'status'>): boolean {
  return a.status === 'SCHEDULED' || a.status === 'CONFIRMED'
}

const timeFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: DEMO_TIMEZONE, hour: '2-digit', minute: '2-digit' })
/** « 08:20 », à l'heure du Bénin. */
export function formatTime(timestamp: string): string {
  return timeFormat.format(new Date(timestamp))
}

/** Jour (AAAA-MM-JJ) d'un horodatage, à l'heure du Bénin. */
export function dayOf(timestamp: string): string {
  return todayIso(new Date(timestamp))
}

const longDay = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const shortDay = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit' })
const utc = (day: string) => new Date(`${day}T00:00:00Z`)

/** « lundi 4 janvier 2027 » pour « 2027-01-04 ». */
export function formatLongDay(day: string): string {
  return longDay.format(utc(day))
}
/** « lun. 04/01 » */
export function formatShortDay(day: string): string {
  return shortDay.format(utc(day))
}
/** « lundi 4 janvier 2027 à 08:20 » */
export function formatAppointmentAt(timestamp: string): string {
  return `${formatLongDay(dayOf(timestamp))} à ${formatTime(timestamp)}`
}

export function addDays(day: string, count: number): string {
  const date = utc(day)
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}
/** Lundi de la semaine de ce jour. */
export function mondayOf(day: string): string {
  return addDays(day, -((utc(day).getUTCDay() + 6) % 7))
}
export function isIsoDay(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utc(value).getTime()) && utc(value).toISOString().startsWith(value)
}

export function minutesBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 60_000)
}

/** « F, 34 ans » */
export function sexAge(a: Pick<Appointment, 'gender' | 'birth_date' | 'birth_date_is_estimated'>): string {
  return `${a.gender === 'F' ? 'F' : 'H'}, ${formatAge(a.birth_date, a.birth_date_is_estimated)}`
}

/** Un collègue a modifié le rendez-vous depuis la dernière lecture. */
export function isConflict(error: Error | null): boolean {
  return error instanceof ServiceError && error.code === '40001'
}

/** Après un conflit, l'écran s'est déjà relu : inutile de demander de recharger. */
export function actionError(error: Error): string {
  return isConflict(error)
    ? 'Ce rendez-vous venait d’être modifié. L’écran est maintenant à jour : vérifiez, puis recommencez.'
    : error.message
}

const CONFIRM_CODES: ConfirmCode[] = ['OUTSIDE_HOURS', 'SLOT_TAKEN', 'SAME_DAY']
/** Points à confirmer lus dans l'indice de la base (« CONFIRM:SLOT_TAKEN,SAME_DAY »), sinon null. */
export function confirmCodes(hint: string | null | undefined): ConfirmCode[] | null {
  if (!hint?.startsWith('CONFIRM:')) return null
  const codes = hint.slice('CONFIRM:'.length).split(',')
  return CONFIRM_CODES.filter((c) => codes.includes(c))
}

/** Ce que l'accueil doit savoir en plus du statut. */
export function appointmentWarning(a: Appointment): string | null {
  if (a.patient_status === 'DECEASED' && isUpcoming(a)) return 'Patient décédé : annulez ce rendez-vous.'
  if (a.practitioner_absent) {
    return a.status === 'ARRIVED' ? 'Praticien absent : un autre peut recevoir ce patient.' : 'Praticien absent ou agenda fermé : à déplacer.'
  }
  if (a.status === 'COMPLETED' && !a.seen_by_name) return 'Reparti sans consultation.'
  if (isUpcoming(a) && dayOf(a.starts_at) < todayIso()) return 'Jour passé : notez s’il est venu ou absent, ou déplacez.'
  return null
}
