import { formatAge } from '@/core/format/dates'
import type { BoardTicket } from '../types'

/** « 12 min », « 1 h 05 », « à l'instant ». */
export function formatWait(sinceIso: string | null, now: number): string {
  if (!sinceIso) return ''
  const minutes = Math.max(0, Math.floor((now - new Date(sinceIso).getTime()) / 60_000))
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
}

export function ticketPatientName(t: Pick<BoardTicket, 'last_name' | 'first_name'>): string {
  return `${t.last_name} ${t.first_name}`
}

export function ticketSexAge(t: Pick<BoardTicket, 'gender' | 'birth_date' | 'birth_date_is_estimated'>): string {
  const sex = t.gender === 'F' ? 'F' : t.gender === 'M' ? 'M' : '?'
  return `${sex}, ${formatAge(t.birth_date, t.birth_date_is_estimated)}`
}
