import { useState } from 'react'
import { Link } from 'react-router'
import { todayIso } from '@/core/format/dates'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { amountText, CLASS_LABELS, lastDay, periodProblem, periodText, yearBounds } from '../components/accountingDisplay'
import { saveCsv } from '../components/csv'
import { AccountingPage, Loaded } from '../components/Parts'
import { PeriodFields } from '../components/PeriodFields'
import { ReportActions, ReportSheet } from '../components/Report'
import { useBalance, usePeriods } from '../hooks/useAccounting'
import type { BalanceRow, PeriodRow } from '../types'

const COLUMNS = ['opening_debit', 'opening_credit', 'debit', 'credit', 'closing_debit', 'closing_credit'] as const

function sums(rows: BalanceRow[]) {
  return COLUMNS.map((c) => rows.reduce((sum, r) => sum + r[c], 0))
}

function Amounts({ values, zero = false }: { values: number[]; zero?: boolean }) {
  return <>{values.map((v, i) => <td key={COLUMNS[i]} className="py-1.5 pl-3 text-right whitespace-nowrap">{zero ? formatNumber(v) : amountText(v)}</td>)}</>
}

function Balance({ periods }: { periods: PeriodRow[] }) {
  const today = lastDay(periods, todayIso())
  const [dates, setDates] = useState({ from: yearBounds(periods, today)?.from ?? today, to: today })
  const problem = periodProblem(dates.from, dates.to)
  const balance = useBalance(dates, problem === null)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3"><PeriodFields {...dates} onChange={setDates} /></div>
      <p className="text-sm text-slate-700">Chaque compte sur une ligne : ce qu’il avait au début, ce qui a bougé, ce qu’il a à la fin. Seules les écritures validées comptent. Une année close se lit avant son écriture de clôture, et les soldes de départ sont au début, pas dans les mouvements : le livre-journal, lui, contient les deux.</p>
      {problem ? <ErrorText>{problem}</ErrorText> : (
        <Loaded query={balance}>
          {(rows) => {
            if (rows.length === 0) return <p className="text-slate-600">Aucune écriture validée sur cette période.</p>
            const total = sums(rows)
            const balanced = total[0] === total[1] && total[2] === total[3] && total[4] === total[5]
            const classes = [...new Set(rows.map((r) => Number(r.account_number[0])))]
            return (
              <>
                <ReportActions onCsv={() => saveCsv(`balance-${dates.from}-${dates.to}`, [
                  ['Compte', (r) => r.account_number], ['Nom', (r) => r.account_name], ['Début, débit', (r) => r.opening_debit], ['Début, crédit', (r) => r.opening_credit],
                  ['Mouvements, débit', (r) => r.debit], ['Mouvements, crédit', (r) => r.credit], ['Fin, débit', (r) => r.closing_debit], ['Fin, crédit', (r) => r.closing_credit],
                ], rows)} />
                <ReportSheet title="Balance générale" period={periodText(dates.from, dates.to)}>
                <table aria-label="Balance générale" className="w-full text-left text-sm">
                  <thead className="text-slate-600">
                    <tr>
                      <th rowSpan={2} className="pr-3 pb-1 align-bottom font-medium">Compte</th>
                      <th colSpan={2} className="pl-3 text-center font-medium">Solde au début</th>
                      <th colSpan={2} className="pl-3 text-center font-medium">Mouvements</th>
                      <th colSpan={2} className="pl-3 text-center font-medium">Solde à la fin</th>
                    </tr>
                    <tr className="border-b border-slate-200">
                      {['Débit', 'Crédit', 'Débit', 'Crédit', 'Débit', 'Crédit'].map((t, i) => <th key={i} className="pb-1 pl-3 text-right font-medium">{t}</th>)}
                    </tr>
                  </thead>
                  {classes.map((c) => {
                    const own = rows.filter((r) => Number(r.account_number[0]) === c)
                    return (
                      <tbody key={c}>
                        {own.map((r) => (
                          <tr key={r.account_id ?? 'previous'} className="border-b border-slate-100">
                            <td className="py-1.5 pr-3">
                              {r.account_id ? <Link className="font-medium text-(--mod) underline" to={`/comptabilite/grand-livre?compte=${r.account_number}&du=${dates.from}&au=${dates.to}`}>{r.account_number}</Link> : r.account_number} {r.account_name}
                            </td>
                            <Amounts values={COLUMNS.map((k) => r[k])} />
                          </tr>
                        ))}
                        <tr className="bg-slate-50 font-medium"><td className="py-1.5 pr-3">{CLASS_LABELS[c]}</td><Amounts values={sums(own)} /></tr>
                      </tbody>
                    )
                  })}
                  <tfoot><tr className="font-semibold"><td className="py-2 pr-3">Total</td><Amounts values={total} zero /></tr></tfoot>
                </table>
                </ReportSheet>
                {balanced ? <p className="text-sm text-emerald-900">La balance est équilibrée : le débit et le crédit sont égaux. Cela ne prouve pas que chaque compte est le bon.</p>
                  : <ErrorText>Le débit et le crédit ne sont pas égaux. Prévenez l’administrateur.</ErrorText>}
              </>
            )
          }}
        </Loaded>
      )}
    </div>
  )
}

/** Balance générale. */
export function BalancePage() {
  const periods = usePeriods()
  return <AccountingPage title="balance"><Loaded query={periods}>{(p) => p.length === 0 ? <p>La comptabilité n’est pas encore démarrée.</p> : <Balance periods={p} />}</Loaded></AccountingPage>
}
