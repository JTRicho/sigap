import { todayIso } from '@/core/format/dates'
import type { LabRange, LabResultFlag } from '../types'

function isoDayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/**
 * Âge en jours au prélèvement (comme la base : jour du prélèvement au Bénin moins date de
 * naissance), ou aujourd'hui si rien n'est encore prélevé.
 */
export function ageInDays(birthDate: string | null, at: Date = new Date()): number | null {
  if (!birthDate) return null
  return Math.max(0, isoDayNumber(todayIso(at)) - isoDayNumber(birthDate))
}

/** Signalement d'une valeur numérique saisie (même règle que la base), ou null. */
export function numericFlag(raw: string, range: LabRange | null): LabResultFlag | null {
  const text = raw.trim().replace(',', '.')
  if (!range || text === '' || !/^-?\d+(\.\d+)?$/.test(text)) return null
  const v = Number(text)
  if (range.critical_low !== null && v < range.critical_low) return 'CRITICAL_LOW'
  if (range.critical_high !== null && v > range.critical_high) return 'CRITICAL_HIGH'
  if (range.low !== null && v < range.low) return 'LOW'
  if (range.high !== null && v > range.high) return 'HIGH'
  return 'NORMAL'
}

/** Valeur numérique hors des bornes « impossibles » du paramètre : message, sinon null (même règle que la base). */
export function implausibleText(raw: string, p: { plausible_min: number | null; plausible_max: number | null; unit: string | null }): string | null {
  const text = raw.trim().replace(',', '.')
  if (text === '' || !/^-?\d+(\.\d+)?$/.test(text)) return null
  const v = Number(text)
  const lo = p.plausible_min
  const hi = p.plausible_max
  if ((lo === null || v >= lo) && (hi === null || v <= hi)) return null
  const unit = p.unit ? ` ${p.unit}` : ''
  const fmt = (n: number) => formatNumber(n)
  const expected = lo !== null && hi !== null ? `attendu entre ${fmt(lo)} et ${fmt(hi)}${unit}`
    : lo !== null ? `attendu au moins ${fmt(lo)}${unit}` : `attendu au plus ${fmt(hi as number)}${unit}`
  return `Valeur impossible (${expected}) : vérifiez la virgule et l’unité.`
}

/** Signalement d'un choix saisi (hors des valeurs normales = anormal), ou null. */
export function choiceFlag(value: string, normal: string[] | null): LabResultFlag | null {
  if (!value || !normal?.length) return null
  return normal.includes(value) ? 'NORMAL' : 'ABNORMAL'
}

/**
 * Norme qui s'applique (même choix que la base) : la tranche d'âge la plus étroite, puis celle
 * du sexe du patient avant celle des deux sexes.
 */
export function pickRange(ranges: LabRange[], sex: string | null, ageDays: number | null): LabRange | null {
  if (ageDays === null) return null
  const fits = ranges.filter((r) => (r.sex === null || r.sex === sex) && ageDays >= r.age_min_days
    && (r.age_max_days === null || ageDays < r.age_max_days))
  fits.sort((a, b) => ((a.age_max_days ?? 100000) - a.age_min_days) - ((b.age_max_days ?? 100000) - b.age_min_days)
    || Number(b.sex !== null) - Number(a.sex !== null) || b.age_min_days - a.age_min_days)
  return fits[0] ?? null
}

/** Nombre à la française (virgule), sans zéros inutiles. */
export function formatNumber(value: number | null | undefined, decimals = 4): string {
  if (value === null || value === undefined) return ''
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: decimals, useGrouping: false }).format(value)
}

/** Norme en clair : « 3,5 – 10 », « < 5 », « > 1 ». */
export function formatBounds(low: number | null, high: number | null): string {
  if (low !== null && high !== null) return `${formatNumber(low)} – ${formatNumber(high)}`
  if (high !== null) return `< ${formatNumber(high)}`
  if (low !== null) return `> ${formatNumber(low)}`
  return ''
}

export const FLAG_LABELS: Record<LabResultFlag, string> = {
  NORMAL: '',
  LOW: 'Bas',
  HIGH: 'Élevé',
  CRITICAL_LOW: 'Critique bas',
  CRITICAL_HIGH: 'Critique haut',
  ABNORMAL: 'Anormal',
}

export const FLAG_TONES: Record<LabResultFlag, string> = {
  NORMAL: '',
  LOW: 'bg-amber-100 text-amber-900',
  HIGH: 'bg-amber-100 text-amber-900',
  CRITICAL_LOW: 'bg-red-700 text-white',
  CRITICAL_HIGH: 'bg-red-700 text-white',
  ABNORMAL: 'bg-amber-100 text-amber-900',
}

export function isCritical(flag: string | null): boolean {
  return flag === 'CRITICAL_LOW' || flag === 'CRITICAL_HIGH'
}

/** Âge en clair pour une tranche de normes (jours stockés en base). */
export function formatAgeDays(days: number): string {
  if (days === 0) return '0'
  if (days % 365 === 0) return `${days / 365} an${days / 365 > 1 ? 's' : ''}`
  if (days % 30 === 0) return `${days / 30} mois`
  return `${days} j`
}
