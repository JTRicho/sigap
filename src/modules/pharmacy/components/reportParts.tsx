import { useState } from 'react'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import type { ReportPeriod } from '../types'
import { checkPeriod, presetOf, presetPeriod, toCsv, type ReportColumn } from './reportUtils'

const PRESETS = [
  { value: 'month', label: 'Ce mois-ci' },
  { value: 'last-month', label: 'Le mois dernier' },
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
  { value: 'custom', label: 'Autre période…' },
]

/** Choix de la période : un préréglage, ou deux dates. `onChange` ne reçoit qu'une période valable. */
export function PeriodPicker({ value, onChange }: { value: ReportPeriod; onChange: (p: ReportPeriod) => void }) {
  // Le préréglage affiché découle de la période active ; « Autre période… » ouvre les deux dates.
  const [customOpen, setCustomOpen] = useState(() => presetOf(value) === 'custom')
  const [draft, setDraft] = useState<ReportPeriod>(value)
  const preset = customOpen ? 'custom' : presetOf(value)
  const problem = preset === 'custom' ? checkPeriod(draft) : null
  return (
    <div className="flex flex-wrap items-end gap-3">
      <SelectField label="Période" className="w-56" value={preset} placeholder="—" options={PRESETS} onChange={(e) => {
        const next = e.target.value || 'month'
        if (next === 'custom') {
          setCustomOpen(true)
          setDraft(value)
        } else {
          setCustomOpen(false)
          onChange(presetPeriod(next))
        }
      }} />
      {preset === 'custom' && (
        <>
          <TextField label="Du" type="date" className="w-44" value={draft.from} max={todayIso()} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
          <TextField label="Au" type="date" className="w-44" value={draft.to} max={todayIso()} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
          <Button variant="dark" disabled={problem !== null} onClick={() => onChange(draft)}>Afficher</Button>
          {problem && <p role="alert" className="w-full text-sm text-red-800">{problem}</p>}
        </>
      )}
    </div>
  )
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/** Tableau d'un état, avec export pour le tableur et avertissement si la liste est coupée. */
export function ReportTable<T>({ columns, rows, fileName, total, empty, stale = false }: {
  columns: ReportColumn<T>[]; rows: T[]; fileName: string; total?: number; empty: string
  /** Lignes d'une demande précédente, affichées pendant le chargement : ni export ni impression. */
  stale?: boolean
}) {
  const shown = columns.filter((c) => !c.csvOnly)
  if (rows.length === 0) return <p className="text-slate-600">{empty}</p>
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Button variant="outline" disabled={stale} onClick={() => download(fileName, toCsv(columns, rows))}>Télécharger pour le tableur (CSV)</Button>
        <Button variant="outline" disabled={stale} onClick={() => window.print()}>Imprimer</Button>
        <span className="text-sm text-slate-600">{rows.length} {rows.length > 1 ? 'lignes' : 'ligne'}</span>
      </div>
      {total != null && total > rows.length && (
        <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-950">
          Seules les {rows.length} premières lignes sur {total} sont affichées : réduisez la période ou filtrez.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-600">
              {shown.map((c) => <th key={c.label} className={`py-2 pr-3 font-medium ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-slate-100 align-top">
                {shown.map((c) => <td key={c.label} className={`py-1.5 pr-3 ${c.right ? 'whitespace-nowrap text-right' : ''}`}>{c.show(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
