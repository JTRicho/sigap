import { formatDate, todayIso } from '@/core/format/dates'
import type { ConsultationCare, SheetCare } from '../types'

/** Rythmes proposés au médecin (heures entre deux séances), comme dans la base. */
export const RHYTHMS: { value: string; label: string }[] = [
  { value: '6', label: 'toutes les 6 heures' },
  { value: '8', label: 'toutes les 8 heures' },
  { value: '12', label: 'toutes les 12 heures' },
  { value: '24', label: 'une fois par jour' },
  { value: '48', label: 'un jour sur deux' },
  { value: '72', label: 'tous les trois jours' },
  { value: '168', label: 'une fois par semaine' },
]

/** « Une seule fois », « 6 fois, toutes les 12 heures » */
export function rhythmText(c: Pick<ConsultationCare, 'sessions_planned' | 'interval_hours'>): string {
  if (c.sessions_planned === 1) return 'une seule fois'
  return `${c.sessions_planned} fois, ${RHYTHMS.find((r) => r.value === String(c.interval_hours))?.label ?? ''}`
}

/** « Ceftriaxone 1 g injectable, dose : 1 g, Intraveineuse » */
export const careText = (c: Pick<ConsultationCare, 'label' | 'dose' | 'route'>) => [c.label, c.dose && `dose : ${c.dose}`, c.route].filter(Boolean).join(', ')

export type DueGroup = 'late' | 'today' | 'later' | 'missed'
/** Retard à partir duquel le patient n'est sans doute pas revenu. */
const MISSED_DAYS = 3
/** Marge laissée à une séance dont l'heure compte (rythme de moins d'un jour). */
const GRACE_MS = 3_600_000

export function dueGroup(dueAt: string, intervalHours: number | null, now = Date.now()): DueGroup {
  const day = todayIso(new Date(dueAt))
  if (day > todayIso(new Date(now))) return 'later'
  if (day < todayIso(new Date(now - MISSED_DAYS * 86_400_000))) return 'missed'
  const byHour = intervalHours !== null && intervalHours < 24
  return day < todayIso(new Date(now)) || (byHour && Date.parse(dueAt) + GRACE_MS < now) ? 'late' : 'today'
}

export const isFuture = (iso: string) => Date.parse(iso) > Date.now()

/** Moment de la prochaine séance : l'heure pour un rythme de moins d'un jour, sinon le jour. */
export function dueText(dueAt: string, intervalHours: number | null, formatTime: (iso: string) => string): string {
  return intervalHours !== null && intervalHours < 24 ? formatTime(dueAt) : formatDate(todayIso(new Date(dueAt)))
}

export const doneCount = (c: Pick<SheetCare, 'sessions'>) =>
  c.sessions.filter((s) => s.status === 'RECORDED' && s.outcome === 'DONE').length

export function lastDone(c: Pick<SheetCare, 'sessions'>): string | null {
  const done = c.sessions.filter((s) => s.status === 'RECORDED' && s.outcome === 'DONE').map((s) => Date.parse(s.performed_at))
  return done.length > 0 ? new Date(Math.max(...done)).toISOString() : null
}

/** Prochaine séance prévue, comme dans la base : dernière séance faite + rythme, sinon le premier jour demandé. */
export function nextDue(c: Pick<SheetCare, 'interval_hours' | 'starts_on' | 'activated_at'>, lastDoneAt: string | null): string {
  if (lastDoneAt !== null && c.interval_hours !== null) return new Date(Date.parse(lastDoneAt) + c.interval_hours * 3_600_000).toISOString()
  const start = c.starts_on ? Date.parse(`${c.starts_on}T00:00:00+01:00`) : 0
  return new Date(Math.max(start, Date.parse(c.activated_at as string))).toISOString()
}

/** Reste-t-il des séances à faire ? */
export const isOpen = (c: SheetCare) => c.status === 'ACTIVE' && doneCount(c) < c.sessions_planned
