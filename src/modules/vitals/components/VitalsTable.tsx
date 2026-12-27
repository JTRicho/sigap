import type { ReactNode } from 'react'
import { formatDayTime } from '@/core/format/dates'
import type { VitalSignsWithAuthor } from '../types'
import { fr, vitalFlags, type Flag } from './vitalValues'


function Cell({ flag, children }: { flag?: Flag; children: ReactNode }) {
  return (
    <td className={`px-2 py-1.5 text-right tabular-nums ${flag ? 'font-semibold text-red-800' : ''}`}>
      {children}
      {flag && <span className="sr-only">{flag === 'high' ? ' (élevée)' : ' (basse)'}</span>}
      {flag && <span aria-hidden="true">{flag === 'high' ? ' ▲' : ' ▼'}</span>}
    </td>
  )
}

interface VitalsTableProps {
  rows: VitalSignsWithAuthor[]
  caption: string
  isAdult: (row: VitalSignsWithAuthor) => boolean
  /** Colonne en tête de ligne (ex. nom du patient). */
  leading?: { header: string; render: (row: VitalSignsWithAuthor) => ReactNode }
  /** Colonne d'actions en fin de ligne (ex. « Corriger »). */
  action?: (row: VitalSignsWithAuthor) => ReactNode
}

/** Tableau des constantes ; les valeurs hors repères adultes sont en rouge avec ▲ ou ▼. */
export function VitalsTable({ rows, caption, isAdult, leading, action }: VitalsTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-slate-300 text-left text-xs font-semibold text-(--mod)">
            <th scope="col" className="px-2 py-1.5">Date</th>
            {leading && <th scope="col" className="px-2 py-1.5">{leading.header}</th>}
            <th scope="col" className="px-2 py-1.5 text-right">T° (°C)</th>
            <th scope="col" className="px-2 py-1.5 text-right">TA (mmHg)</th>
            <th scope="col" className="px-2 py-1.5 text-right">Pouls</th>
            <th scope="col" className="px-2 py-1.5 text-right">FR</th>
            <th scope="col" className="px-2 py-1.5 text-right">SpO₂ (%)</th>
            <th scope="col" className="px-2 py-1.5 text-right">Poids (kg)</th>
            <th scope="col" className="px-2 py-1.5 text-right">Taille (cm)</th>
            <th scope="col" className="px-2 py-1.5 text-right">IMC</th>
            <th scope="col" className="px-2 py-1.5">Saisi par</th>
            {action && <th scope="col" className="px-2 py-1.5"><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => {
            const flags = vitalFlags(row, isAdult(row))
            return (
              <tr key={row.id} className="align-top">
                <td className="whitespace-nowrap px-2 py-1.5 text-slate-700">{formatDayTime(row.recorded_at)}</td>
                {leading && <td className="px-2 py-1.5">{leading.render(row)}</td>}
                <Cell flag={flags.temperature}>{fr(row.temperature)}</Cell>
                <Cell flag={flags.bp}>{row.systolic_bp === null ? '—' : `${row.systolic_bp}/${row.diastolic_bp}`}</Cell>
                <Cell flag={flags.heartRate}>{fr(row.heart_rate)}</Cell>
                <Cell flag={flags.respiratoryRate}>{fr(row.respiratory_rate)}</Cell>
                <Cell flag={flags.oxygenSaturation}>{fr(row.oxygen_saturation)}</Cell>
                <Cell>{fr(row.weight)}</Cell>
                <Cell>{fr(row.height)}</Cell>
                <Cell>{fr(row.bmi)}</Cell>
                <td className="px-2 py-1.5 text-slate-700">
                  {row.recorded_by_name ?? '—'}
                  {row.corrected_by_name && <span className="block text-xs text-slate-600">corrigé par {row.corrected_by_name}, {formatDayTime(row.updated_at)}</span>}
                  {row.notes && <span className="block text-xs text-slate-500">{row.notes}</span>}
                </td>
                {action && <td className="px-2 py-1.5 text-right">{action(row)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
