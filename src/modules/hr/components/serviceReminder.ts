import type { AttendanceRow } from '../types'
import { currentPresence } from './scheduleDisplay'

/** L'arrivée se rattache au planning à partir de deux heures avant le début (même règle que la base). */
const EARLY_MS = 2 * 60 * 60 * 1000

export type Reminder =
  | { kind: 'EXPECTED' | 'LATER' | 'MISSED'; shift: AttendanceRow }
  | { kind: 'STILL_OPEN'; since: string }
  | { kind: 'NOT_PLANNED' }

/** Ce qu'il faut rappeler à la connexion, d'après les lignes d'hier et d'aujourd'hui ; null : rien à dire. */
export function serviceReminder(rows: AttendanceRow[], today: string, now: number): Reminder | null {
  const present = currentPresence(rows)
  if (present) return present.state === 'OVERDUE' ? { kind: 'STILL_OPEN', since: present.clocked_in_at as string } : null
  const expected = rows.find((r) => r.state === 'EXPECTED')
  if (expected) return { kind: 'EXPECTED', shift: expected }
  const todays = rows.filter((r) => r.work_date === today)
  const next = todays.find((r) => r.state === 'UPCOMING')
  if (next) return { kind: Date.parse(next.starts_at as string) - now <= EARLY_MS ? 'EXPECTED' : 'LATER', shift: next }
  if (todays.some((r) => r.state === 'DONE')) return null
  const missed = todays.find((r) => r.state === 'MISSING')
  return missed ? { kind: 'MISSED', shift: missed } : { kind: 'NOT_PLANNED' }
}
