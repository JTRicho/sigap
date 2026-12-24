import { DEMO_TIMEZONE } from '@/core/config/app'
import { todayIso } from '@/core/format/dates'
import type { ReactNode } from 'react'
import type { ReportPeriod } from '../types'
import { addDays } from './pharmacyChecks'

/** Période d'un préréglage, jours du calendrier (du … au … inclus). */
export function presetPeriod(preset: string, today: string = todayIso()): ReportPeriod {
  const [y, m] = today.split('-').map(Number)
  const first = `${today.slice(0, 7)}-01`
  if (preset === 'month') return { from: first, to: today }
  if (preset === 'last-month') {
    const py = m === 1 ? y - 1 : y
    const pm = m === 1 ? 12 : m - 1
    return { from: `${py}-${String(pm).padStart(2, '0')}-01`, to: addDays(first, -1) }
  }
  const days = Number(preset)
  return { from: addDays(today, -(days - 1)), to: today }
}

/** Ce que la base refuserait pour une période. */
export function checkPeriod(p: ReportPeriod): string | null {
  if (!p.from || !p.to) return 'Indiquez la période (du … au …).'
  if (p.from > p.to) return 'La date de début est après la date de fin.'
  if (addDays(p.from, 365) < p.to) return 'La période ne peut pas dépasser un an.'
  return null
}

/** Une colonne d'un état : texte affiché, et valeur brute pour l'export (nombre sans séparateur). */
export interface ReportColumn<T> {
  label: string
  show: (row: T) => ReactNode
  csv: (row: T) => string | number | null | undefined
  right?: boolean
  /** Colonne de l'export seulement (à l'écran, l'information est déjà sous une autre colonne). */
  csvOnly?: boolean
}

/** Fichier CSV pour un tableur français : séparateur « ; », guillemets, BOM pour les accents. */
export function toCsv<T>(columns: ReportColumn<T>[], rows: T[]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v == null) return ''
    // Texte commençant par = + - @ : le tableur l'exécuterait comme une formule.
    const s = typeof v === 'number' ? String(v).replace('.', ',') : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [columns.map((c) => cell(c.label)), ...rows.map((r) => columns.map((c) => cell(c.csv(r))))]
  return `\uFEFF${lines.map((l) => l.join(';')).join('\r\n')}\r\n`
}

const csvDateTime = new Intl.DateTimeFormat('fr-FR', {
  timeZone: DEMO_TIMEZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
})

/** Horodatage pour l'export : « 20/12/2026 22:12 », à l'heure du Bénin (reconnu comme date par le tableur). */
export function csvDateTimeOf(timestamp: string | null | undefined): string | null {
  return timestamp ? csvDateTime.format(new Date(timestamp)).replace(',', '') : null
}

/** Date pour l'export : « 20/12/2026 ». */
export function csvDateOf(iso: string | null | undefined): string | null {
  return iso ? iso.split('-').reverse().join('/') : null
}

/** Préréglage correspondant exactement à une période, sinon « custom ». */
export function presetOf(p: ReportPeriod, today: string = todayIso()): string {
  for (const preset of ['month', 'last-month', '30', '90', '365']) {
    const q = presetPeriod(preset, today)
    if (q.from === p.from && q.to === p.to) return preset
  }
  return 'custom'
}

/** Période lue dans l'adresse (du, au), ou ce mois-ci si absente ou invalide. */
export function periodFromParams(params: URLSearchParams): ReportPeriod {
  const p = { from: params.get('du') ?? '', to: params.get('au') ?? '' }
  return /^\d{4}-\d{2}-\d{2}$/.test(p.from) && /^\d{4}-\d{2}-\d{2}$/.test(p.to) && checkPeriod(p) === null ? p : presetPeriod('month')
}

/** Enregistre un fichier CSV sur l'ordinateur. */
export function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}
