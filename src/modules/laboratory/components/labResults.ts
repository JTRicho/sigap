import type { LabRange, LabResultFlag } from '../types'

/** Âge en jours à une date (comme la base : date du jour moins date de naissance). */
export function ageInDays(birthDate: string | null, at: Date = new Date()): number | null {
  if (!birthDate) return null
  const birth = new Date(`${birthDate}T00:00:00`)
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate())
  return Math.max(0, Math.round((day.getTime() - birth.getTime()) / 86_400_000))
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
  CRITICAL_LOW: 'Critique (bas)',
  CRITICAL_HIGH: 'Critique (élevé)',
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
