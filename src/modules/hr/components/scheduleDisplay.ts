import { todayIso } from '@/core/format/dates'
import { addDays, formatTime } from '@/modules/appointments/components/appointmentDisplay'
import type { AttendanceRow, AttendanceState, PlannedShift } from '../types'

export const STATE_LABELS: Record<AttendanceState, string> = {
  UPCOMING: 'À venir', EXPECTED: 'Pas encore arrivé(e)', MISSING: 'Pas de pointage', PRESENT: 'Au travail', FORGOTTEN: 'Départ oublié', DONE: 'Terminé',
}
export const STATE_TONES = { UPCOMING: 'slate', EXPECTED: 'amber', MISSING: 'red', PRESENT: 'green', FORGOTTEN: 'red', DONE: 'slate' } as const

/** « 7 h 05 », « 45 min » */
export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`
}

/** « 21:00 à 07:00 » */
export function hoursText(from: string, to: string): string {
  return `${formatTime(from)} à ${formatTime(to)}`
}

/** Retard et départ avant l'heure, en clair. */
export function gapsText(row: Pick<AttendanceRow, 'late_minutes' | 'early_minutes' | 'shift_id'>): string {
  return [
    row.late_minutes > 0 && `retard de ${durationText(row.late_minutes)}`, row.early_minutes > 0 && `parti(e) ${durationText(row.early_minutes)} avant la fin`, row.shift_id === null && 'pas au planning',
  ].filter(Boolean).join(', ')
}

export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i))
export const weeklyMinutes = (shifts: PlannedShift[]) => shifts.reduce((sum, s) => sum + s.minutes, 0)

/** Heure tapée dans un champ « datetime-local », à l'heure du Bénin (toute l'année à une heure de Greenwich). */
export const toTimestamp = (local: string) => `${local}:00+01:00`
export const toLocalInput = (timestamp: string) => `${todayIso(new Date(timestamp))}T${formatTime(timestamp)}`

export function checkAttendance(d: { employeeId: string; clockedIn: string; clockedOut: string; reason: string }, now = Date.now()): string | null {
  if (!d.employeeId) return 'Choisissez la personne.'
  if (!d.clockedIn) return 'Indiquez l’heure d’arrivée.'
  const start = Date.parse(toTimestamp(d.clockedIn))
  const end = d.clockedOut ? Date.parse(toTimestamp(d.clockedOut)) : null
  if (start > now || (end !== null && end > now)) return 'Notez seulement des heures déjà passées.'
  if (end !== null && end <= start) return 'Le départ vient après l’arrivée.'
  if (!d.reason.trim()) return 'Indiquez pourquoi vous notez ces heures.'
  return null
}

/** Présence en cours de la personne connectée. */
export const currentPresence = (rows: AttendanceRow[]) => rows.find((r) => r.state === 'PRESENT') ?? null

/** Horaire à pointer maintenant, ou le prochain. */
export const nextShift = (rows: AttendanceRow[]) => rows.find((r) => r.state === 'EXPECTED') ?? rows.find((r) => r.state === 'UPCOMING') ?? null
