import { useState } from 'react'
import { todayIso } from '@/core/format/dates'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa, formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { amountText, lastDay, monthLabel, periodProblem, periodText, shownRows } from '../components/accountingDisplay'
import { saveCsv } from '../components/csv'
import { Loaded } from '../components/Parts'
import { PeriodFields } from '../components/PeriodFields'
import { ReportActions, ReportSheet, StatementsPage } from '../components/Report'
import { useIncomeStatement, usePeriods, useYears } from '../hooks/useAccounting'
import type { IncomeRow, PeriodRow } from '../types'

const amounts = (r: IncomeRow) => [r.amount, r.previous_amount]

function Statement({ rows, from, to, all }: { rows: IncomeRow[]; from: string; to: string; all: boolean }) {
  const compare = rows.some((r) => r.previous_amount !== null)
  const result = rows.find((r) => r.code === 'XI')?.amount ?? 0
  const cell = 'py-1 pl-3 text-right whitespace-nowrap'
  return (
    <>
      <ReportActions onCsv={() => saveCsv(`compte-de-resultat-${from}-${to}`, [
        ['Réf.', (r) => r.code], ['Poste', (r) => r.label], ['Montant', (r) => r.amount], ['Même période, un an plus tôt', (r) => r.previous_amount],
      ], rows)} />
      <ReportSheet title="Compte de résultat" period={periodText(from, to)}>
        <p className="text-base">{result > 0 ? 'Bénéfice' : result < 0 ? 'Perte' : 'Résultat'} : <strong>{formatFcfa(Math.abs(result))}</strong></p>
        <table aria-label="Compte de résultat" className="w-full max-w-4xl text-left">
          <thead>
            <tr className="border-b border-slate-300 text-slate-600">
              <th className="w-10 py-1.5 pr-2 font-medium">Réf.</th>
              <th className="py-1.5 pr-3 font-medium">Poste</th>
              <th className="w-36 pl-3 text-right font-medium">Montant</th>
              {compare && <th className="w-44 pl-3 text-right font-medium">Même période, un an plus tôt</th>}
            </tr>
          </thead>
          <tbody>
            {shownRows(rows, amounts, all).map((r) => (
              <tr key={r.code} className={`border-b border-slate-100 ${r.is_total ? 'bg-slate-50 font-semibold' : ''}`}>
                <td className="py-1 pr-2 text-slate-600">{r.code}</td>
                <td className="py-1 pr-3">{r.label}</td>
                <td className={cell}>{r.is_total ? formatNumber(r.amount) : amountText(r.amount)}</td>
                {compare && <td className={cell}>{amountText(r.previous_amount ?? 0)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-600">Une recette est positive, une dépense négative. Chaque ligne en gras additionne des lignes qui la précèdent.</p>
      </ReportSheet>
    </>
  )
}

function Income({ periods }: { periods: PeriodRow[] }) {
  const today = lastDay(periods, todayIso())
  const years = useYears()
  // Le 1er janvier, même si la comptabilité a démarré plus tard : les soldes de départ portent alors le début de l'année.
  const [dates, setDates] = useState({ from: `${today.slice(0, 4)}-01-01`, to: today })
  const [all, setAll] = useState(false)
  const problem = periodProblem(dates.from, dates.to)
  const income = useIncomeStatement(dates, problem === null)
  const shortcuts = [
    { label: monthLabel(`${today.slice(0, 7)}-01`), from: `${today.slice(0, 7)}-01`, to: today },
    ...(years.data ?? []).filter((y) => y.end_date < todayIso()).map((y) => ({ label: `Année ${y.code}`, from: y.start_date, to: y.end_date })),
  ]
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <PeriodFields {...dates} onChange={setDates} />
        {shortcuts.map((s) => <button key={s.label} type="button" className="py-2 text-sm text-(--mod) underline" onClick={() => setDates({ from: s.from, to: s.to })}>{s.label}</button>)}
        <label className="flex gap-2 py-2 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Montrer aussi les lignes vides</label>
      </div>
      <p className="max-w-4xl text-sm text-slate-700">Ce que la clinique a gagné et dépensé sur la période, et ce qu’il en reste. Seules les écritures validées comptent.</p>
      {problem ? <ErrorText>{problem}</ErrorText> : <Loaded query={income}>{(rows) => <Statement rows={rows} {...dates} all={all} />}</Loaded>}
    </div>
  )
}

/** Compte de résultat d'une période. */
export function IncomeStatementPage() {
  const periods = usePeriods()
  return <StatementsPage title="compte de résultat"><Loaded query={periods}>{(p) => p.length === 0 ? <p>La comptabilité n’est pas encore démarrée.</p> : <Income periods={p} />}</Loaded></StatementsPage>
}
