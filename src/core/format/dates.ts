import { DEMO_TIMEZONE } from '@/core/config/app'

/** Date du jour au Bénin, au format AAAA-MM-JJ. */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: DEMO_TIMEZONE }).format(now)
}

/** « 12/04/1990 » à partir de « 1990-04-12 ». */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

/** « 13/12/2026 » pour un horodatage, lu à l'heure du Bénin. */
export function formatTimestampDate(timestamp: string | null | undefined): string {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? '' : formatDate(todayIso(date))
}

/** « 13/12/2026 22:46 », pour un document qui sera relu plus tard. */
export function formatFullDayTime(timestamp: string): string {
  return `${formatTimestampDate(timestamp)} ${formatDayTime(timestamp).split(' ').at(-1)}`
}

/** Âge en années révolues à une date donnée (AAAA-MM-JJ). */
export function ageInYears(birthIso: string, todayIsoValue: string = todayIso()): number {
  const [by, bm, bd] = birthIso.split('-').map(Number)
  const [ty, tm, td] = todayIsoValue.split('-').map(Number)
  let age = ty - by
  if (tm < bm || (tm === bm && td < bd)) age -= 1
  return Math.max(age, 0)
}

/** « 34 ans », « 1 an », « 8 mois » (moins d'un an), avec « env. » si la date est estimée. */
export function formatAge(birthIso: string, estimated = false, todayIsoValue: string = todayIso()): string {
  const years = ageInYears(birthIso, todayIsoValue)
  let text: string
  if (years >= 1) {
    text = `${years} an${years > 1 ? 's' : ''}`
  } else {
    const [by, bm, bd] = birthIso.split('-').map(Number)
    const [ty, tm, td] = todayIsoValue.split('-').map(Number)
    let months = (ty - by) * 12 + (tm - bm)
    if (td < bd) months -= 1
    text = months >= 1 ? `${months} mois` : 'moins d’un mois'
  }
  return estimated ? `env. ${text}` : text
}

/** Date de naissance estimée à partir d'un âge déclaré : le 1er janvier de l'année correspondante. */
export function birthDateFromAge(age: number, todayIsoValue: string = todayIso()): string {
  const year = Number(todayIsoValue.slice(0, 4)) - age
  return `${year}-01-01`
}

/** Date de naissance estimée d'un enfant de moins de 2 ans, dont l'âge se dit en mois. */
export function birthDateFromMonths(months: number, todayIsoValue: string = todayIso()): string {
  const [year, month, day] = todayIsoValue.split('-').map(Number)
  const first = new Date(Date.UTC(year, month - 1 - months, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(day, lastDay))
  return first.toISOString().slice(0, 10)
}

const dateTimeFormat = new Intl.DateTimeFormat('fr-FR', {
  timeZone: DEMO_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

/** « 13/12 08:42 » pour un horodatage, à l'heure du Bénin. */
export function formatDayTime(timestamp: string): string {
  return dateTimeFormat.format(new Date(timestamp))
}
