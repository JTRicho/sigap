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
  WARD_STOCK: 'Pris dans l’armoire du service, non compté',
  OPENED_CONTAINER: 'Flacon ou boîte déjà entamé',
  PATIENT: 'Apporté par le patient ou sa famille',
  OUTSIDE: 'Acheté en dehors de la clinique',
}

export const isDrug = (type: CareType) => type === 'MEDICATION' || type === 'INFUSION'

/** Le soin prescrit : quoi, combien, par où. */
export interface CareWhat {
  type: CareType | ''
  productId: string
  label: string
  dose: string
  route: string
}
export const NO_CARE: CareWhat = { type: '', productId: '', label: '', dose: '', route: '' }

/** Première chose à compléter, ou null. */
export function careProblem({ type, label, dose, route }: CareWhat): string | null {
  if (type === '') return 'Choisissez le type de soin.'
  const drug = isDrug(type)
  if (label.trim() === '') return drug ? 'Indiquez le médicament.' : 'Indiquez le soin à faire.'
  if (!drug) return null
  if (dose.trim() === '') return 'Indiquez la dose.'
  if (/^[\d\s.,/]+$/.test(dose)) return 'Écrivez l’unité de la dose : g, mg, ml, comprimé…'
  if (route.trim() === '') return 'Indiquez la voie : par la bouche, intraveineuse…'
  return null
}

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

export type PlanPeriod = 'now' | 'next' | 'past' | 'past3' | 'past7'
export const PERIOD_LABELS: Record<PlanPeriod, string> = {
  now: 'Maintenant (± 12 heures)',
  next: '24 prochaines heures',
  past: '24 dernières heures',
  past3: '3 derniers jours',
  past7: '7 derniers jours',
}
/** La base limite un service entier à 48 heures ; un seul patient va jusqu'à 8 jours. */
export const WARD_PERIODS: PlanPeriod[] = ['now', 'next', 'past']
export const STAY_PERIODS = Object.keys(PERIOD_LABELS) as PlanPeriod[]

const MINUTE = 60_000
const HOUR = 3_600_000

/** Bornes du plan ; les soins oubliés des 24 dernières heures sont ajoutés par la base. */
export function planRange(period: PlanPeriod, now = Date.now()): { from: string; to: string } {
  const range = (from: number, to: number) => ({ from: new Date(now + from * HOUR).toISOString(), to: new Date(now + to * HOUR).toISOString() })
  switch (period) {
    case 'now': return range(-12, 12)
    case 'next': return range(0, 24)
    // Un peu après maintenant : un soin noté à l'instant doit y figurer.
    case 'past': return range(-24, 0.1)
    case 'past3': return range(-72, 0.1)
    case 'past7': return range(-168, 0.1)
  }
}

/** Tolérances d'affichage (provisoires, au registre des questions). */
const LATE_AFTER = 30 * MINUTE
const SOON = HOUR

export type PlanGroup = 'overdue' | 'now' | 'later' | 'asNeeded' | 'stopped' | 'noted'

/** Prescription arrêtée ou erronée, séjour terminé, patient décédé : ne plus rien donner. */
export function isStopped(r: Pick<CarePlanRow, 'is_closed' | 'order_status' | 'patient_deceased'>): boolean {
  return r.is_closed || r.order_status !== 'ACTIVE' || r.patient_deceased
}

export function groupOf(r: CarePlanRow, now = Date.now()): PlanGroup {
  if (r.performance_id) return 'noted'
  if (isStopped(r)) return 'stopped'
  if (r.planned_at === null) return 'asNeeded'
  const at = Date.parse(r.planned_at)
  return at < now - LATE_AFTER ? 'overdue' : at <= now + SOON ? 'now' : 'later'
}

/** « depuis 3 h 20 », « depuis 45 min » */
export function lateText(plannedAt: string, now = Date.now()): string {
  const minutes = Math.max(1, Math.floor((now - Date.parse(plannedAt)) / MINUTE))
  return minutes < 60 ? `depuis ${minutes} min` : `depuis ${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
}

/** Soin « si besoin » : peut-on le refaire maintenant ? Lu avant de donner, pas après. */
export function asNeededState(
  r: Pick<CarePlanRow, 'start_at' | 'last_done_at' | 'min_interval_minutes' | 'max_per_24h' | 'done_last_24h'>, now = Date.now(),
): { ok: boolean; text: string } {
  const count = r.max_per_24h ? `${r.done_last_24h} fois sur ${r.max_per_24h} en 24 heures` : ''
  const say = (ok: boolean, text: string) => ({ ok, text: [text, count].filter(Boolean).join(' · ') })
  if (Date.parse(r.start_at) > now) return say(false, `Pas avant le ${formatDayTime(r.start_at)} (début de la prescription)`)
  if (r.max_per_24h && r.done_last_24h >= r.max_per_24h) return say(false, 'Maximum atteint : ne pas redonner')
  const next = r.last_done_at && r.min_interval_minutes ? Date.parse(r.last_done_at) + r.min_interval_minutes * MINUTE : 0
  if (next > now) return say(false, `Pas avant le ${formatDayTime(new Date(next).toISOString())}`)
  return say(true, 'Possible maintenant')
}

/** « 1,5 G » et « 1.5 g » : même règle que la base. */
const doseKey = (dose: string) => dose.replace(/\s/g, '').replace(/,/g, '.').toLowerCase()
export const sameDose = (a: string | null, b: string | null) => doseKey(a ?? '') === doseKey(b ?? '')

/** Première heure de soin d'une prescription à heures fixes (heure du Bénin, UTC+1). */
export function firstDailyTime(times: string[], start: string): string | null {
  const from = Date.parse(start)
  const day = new Date(from + HOUR).toISOString().slice(0, 10)
  const all = [0, 1].flatMap((d) => times.map((t) => Date.parse(`${day}T${t.slice(0, 5)}:00+01:00`) + d * 24 * HOUR)).filter((t) => t >= from)
  return all.length > 0 ? new Date(Math.min(...all)).toISOString() : null
}

/** Patients différents qui portent le même nom dans la liste. */
export function homonyms(rows: CarePlanRow[]): Set<string> {
  const byName = new Map<string, Set<string>>()
  for (const r of rows) {
    const name = `${r.patient_last_name} ${r.patient_first_name}`.toLowerCase()
    byName.set(name, (byName.get(name) ?? new Set()).add(r.patient_id))
  }
  return new Set([...byName.values()].filter((ids) => ids.size > 1).flatMap((ids) => [...ids]))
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
