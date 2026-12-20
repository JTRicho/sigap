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
    const s = typeof v === 'number' ? String(v).replace('.', ',') : v
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [columns.map((c) => cell(c.label)), ...rows.map((r) => columns.map((c) => cell(c.csv(r))))]
  return `\uFEFF${lines.map((l) => l.join(';')).join('\r\n')}\r\n`
}
