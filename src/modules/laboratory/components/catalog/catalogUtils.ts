import type { LabRange, LabResultType } from '../../types'

export const RESULT_TYPE_LABELS: Record<LabResultType, string> = {
  NUMERIC: 'Nombre',
  CHOICE: 'Liste de choix',
  TEXT: 'Texte libre',
}

export type AgeUnit = 'days' | 'months' | 'years'

/**
 * La base compte l'âge en jours réels : on convertit avec la durée moyenne d'une année
 * (365,25 jours, années bissextiles comprises) et d'un mois (30,4375 jours).
 */
const AGE_UNIT_LENGTH: Record<AgeUnit, number> = { days: 1, months: 30.4375, years: 365.25 }
export const AGE_UNIT_LABELS: Record<AgeUnit, string> = { days: 'jours', months: 'mois', years: 'ans' }

export function ageToDays(value: number, unit: AgeUnit): number {
  return Math.round(value * AGE_UNIT_LENGTH[unit])
}

/** Jours stockés → nombre + unité la plus lisible (5479 → 15 ans, 91 → 3 mois). */
export function splitAge(days: number | null): { value: string; unit: AgeUnit } {
  if (days === null) return { value: '', unit: 'years' }
  if (days === 0) return { value: '0', unit: 'years' }
  for (const unit of ['years', 'months'] as const) {
    const n = Math.round(days / AGE_UNIT_LENGTH[unit])
    if (n >= 1 && ageToDays(n, unit) === days) return { value: String(n), unit }
  }
  return { value: String(days), unit: 'days' }
}

export function ageText(days: number): string {
  const a = splitAge(days)
  const label = a.unit === 'years' && a.value === '1' ? 'an' : a.unit === 'days' && a.value === '1' ? 'jour' : AGE_UNIT_LABELS[a.unit]
  return `${a.value} ${label}`
}

/** Nombre entier saisi (vide → null, invalide → undefined). */
export function parseWhole(text: string): number | null | undefined {
  const t = text.trim()
  if (t === '') return null
  return /^\d{1,6}$/.test(t) ? Number(t) : undefined
}

/** Nombre décimal à la française (vide → null, invalide → undefined). */
export function parseDecimal(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.')
  if (t === '') return null
  if (!/^-?\d{1,8}(\.\d{1,4})?$/.test(t)) return undefined
  return Number(t)
}

/** « 1,5 » pour 1.5 ; vide pour null. */
export function decimalText(value: number | null): string {
  return value === null ? '' : String(value).replace('.', ',')
}

export type DurationUnit = 'minutes' | 'hours' | 'days'
export const DURATION_MINUTES: Record<DurationUnit, number> = { minutes: 1, hours: 60, days: 1440 }
export const DURATION_LABELS: Record<DurationUnit, string> = { minutes: 'minutes', hours: 'heures', days: 'jours' }

/** « 1 heure », « 2 heures », « 30 minutes ». */
export function durationText(minutes: number): string {
  const d = splitDuration(minutes)
  const one: Record<DurationUnit, string> = { minutes: 'minute', hours: 'heure', days: 'jour' }
  return `${d.value} ${d.value === '1' ? one[d.unit] : DURATION_LABELS[d.unit]}`
}

export function splitDuration(minutes: number | null): { value: string; unit: DurationUnit } {
  if (minutes === null) return { value: '', unit: 'hours' }
  if (minutes % 1440 === 0) return { value: String(minutes / 1440), unit: 'days' }
  if (minutes % 60 === 0) return { value: String(minutes / 60), unit: 'hours' }
  return { value: String(minutes), unit: 'minutes' }
}

const SEX_LABELS: Record<string, string> = { M: 'Hommes', F: 'Femmes' }

/** « Femmes, 15 ans et plus : 12 – 16 (alerte < 7, > 20) » */
export function rangeSummary(r: LabRange, fmt: (n: number) => string): string {
  const who = r.sex ? SEX_LABELS[r.sex] : 'Tous'
  const age = r.age_max_days === null
    ? (r.age_min_days === 0 ? 'tout âge' : `${ageText(r.age_min_days)} et plus`)
    : r.age_min_days === 0 ? `moins de ${ageText(r.age_max_days)}` : `de ${ageText(r.age_min_days)} à moins de ${ageText(r.age_max_days)}`
  const bounds = r.low !== null && r.high !== null ? `${fmt(r.low)} – ${fmt(r.high)}` : r.low !== null ? `> ${fmt(r.low)}` : `< ${fmt(r.high ?? 0)}`
  const alerts = [r.critical_low !== null ? `< ${fmt(r.critical_low)}` : '', r.critical_high !== null ? `> ${fmt(r.critical_high)}` : ''].filter(Boolean)
  return `${who}, ${age} : ${bounds}${alerts.length ? ` (critique ${alerts.join(' ou ')})` : ''}`
}
