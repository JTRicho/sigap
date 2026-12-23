import { formatDayTime } from '@/core/format/dates'
import type { CareOrder, CarePlanRow, CareType, ProductSource, ScheduleType } from '../types'

export const CARE_LABELS: Record<CareType, string> = {
  MEDICATION: 'Médicament',
  INFUSION: 'Perfusion',
  DRESSING: 'Pansement',
  MONITORING: 'Surveillance',
  HYGIENE: 'Toilette et confort',
  OTHER: 'Autre soin',
}
export const SCHEDULE_LABELS: Record<ScheduleType, string> = {
  ONCE: 'Une seule fois',
  DAILY_TIMES: 'Chaque jour à heures fixes',
  INTERVAL: 'À intervalle régulier',
  AS_NEEDED: 'Si besoin',
}
/** Provenances sans déduction du stock. */
export const SOURCE_LABELS: Record<Exclude<ProductSource, 'PHARMACY'>, string> = {
  WARD_STOCK: 'Armoire du service (sans déduire le stock)',
  OPENED_CONTAINER: 'Flacon ou boîte déjà entamé',
  PATIENT: 'Apporté par le patient ou sa famille',
  OUTSIDE: 'Acheté en dehors de la clinique',
}

export const isDrug = (type: CareType) => type === 'MEDICATION' || type === 'INFUSION'

/** « 6 heures », « 1 heure 30 », « 45 minutes », « 2 jours » */
export function formatMinutes(minutes: number): string {
  if (minutes >= 2880 && minutes % 1440 === 0) return `${minutes / 1440} jours`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} minutes`
  return `${hours} heure${hours > 1 ? 's' : ''}${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`
}

type Schedule = Pick<CareOrder, 'schedule_type' | 'daily_times' | 'interval_minutes' | 'as_needed_reason' | 'min_interval_minutes' | 'max_per_24h' | 'start_at'>

/** Une prescription dite en une phrase, relue par le médecin avant l'envoi et par l'infirmier ensuite. */
export function scheduleText(o: Schedule): string {
  switch (o.schedule_type) {
    case 'ONCE':
      return `une fois, le ${formatDayTime(o.start_at)}`
    case 'DAILY_TIMES':
      return `chaque jour à ${(o.daily_times ?? []).map((t) => t.slice(0, 5)).join(', ')}`
    case 'INTERVAL':
      return `toutes les ${formatMinutes(o.interval_minutes ?? 0)}`
    case 'AS_NEEDED':
      return asNeededText(o)
  }
}

export function asNeededText(o: Pick<CarePlanRow, 'as_needed_reason' | 'min_interval_minutes' | 'max_per_24h'>): string {
  const limits = [
    o.min_interval_minutes && `au moins ${formatMinutes(o.min_interval_minutes)} entre deux`,
    o.max_per_24h && `${o.max_per_24h} fois au plus en 24 heures`,
  ].filter(Boolean).join(', ')
  return `si besoin : ${o.as_needed_reason ?? ''}${limits && ` (${limits})`}`
}

export type PlanPeriod = 'now' | 'next' | 'past'
export const PERIOD_LABELS: Record<PlanPeriod, string> = {
  now: 'Maintenant (12 heures avant et après)',
  next: '24 prochaines heures',
  past: '24 dernières heures',
}

const HOUR = 3_600_000

/** Bornes du plan ; les soins oubliés des 24 dernières heures sont ajoutés par la base. */
export function planRange(period: PlanPeriod, now = Date.now()): { from: string; to: string } {
  const at = (h: number) => new Date(now + h * HOUR).toISOString()
  // « past » va un peu après maintenant : un soin noté à l'instant doit y figurer.
  return period === 'now' ? { from: at(-12), to: at(12) } : period === 'next' ? { from: at(0), to: at(24) } : { from: at(-24), to: at(0.1) }
}

export interface PlanGroups {
  overdue: CarePlanRow[]
  todo: CarePlanRow[]
  asNeeded: CarePlanRow[]
  /** Soin arrêté ou séjour terminé : plus à faire, mais un soin déjà donné peut encore se noter. */
  closed: CarePlanRow[]
  noted: CarePlanRow[]
}

export function groupPlan(rows: CarePlanRow[]): PlanGroups {
  const g: PlanGroups = { overdue: [], todo: [], asNeeded: [], closed: [], noted: [] }
  for (const r of rows) {
    if (r.performance_id) g.noted.push(r)
    else if (r.is_closed) g.closed.push(r)
    else if (r.planned_at === null) g.asNeeded.push(r)
    else if (r.is_overdue) g.overdue.push(r)
    else g.todo.push(r)
  }
  g.noted.reverse()
  return g
}

/** La base refuse de noter un soin prévu dans plus de 4 heures. */
export function canNote(r: Pick<CarePlanRow, 'planned_at'>, now = Date.now()): boolean {
  return r.planned_at === null || Date.parse(r.planned_at) <= now + 4 * HOUR
}

/** L'heure réelle est obligatoire pour une saisie faite après coup. */
export function needsTime(r: Pick<CarePlanRow, 'planned_at' | 'is_closed' | 'patient_deceased'>, now = Date.now()): boolean {
  return r.is_closed || r.patient_deceased || (r.planned_at !== null && Date.parse(r.planned_at) < now - HOUR)
}

export const rowKey = (r: CarePlanRow) => `${r.care_order_id} ${r.performance_id ?? ''} ${r.planned_at ?? ''}`
