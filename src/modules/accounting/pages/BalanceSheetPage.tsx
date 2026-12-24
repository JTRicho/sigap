import { useState } from 'react'
import { formatDate, todayIso } from '@/core/format/dates'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa, formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { amountText, lastDay, shownRows } from '../components/accountingDisplay'
import { saveCsv } from '../components/csv'
import { Loaded } from '../components/Parts'
import { ReportActions, ReportSheet, StatementsPage } from '../components/Report'
import { useBalanceSheet, usePeriods, useYears } from '../hooks/useAccounting'
import type { PeriodRow, SheetRow } from '../types'

const amounts = (r: SheetRow) => [r.gross, r.reduction, r.net, r.previous_net]
/** Le repère officiel d'un poste ; vide pour la ligne ajoutée par SIGAP. */
const mark = (code: string) => (code === 'PRIOR' ? '' : code)

function Side({ title, rows, assets, compare }: { title: string; rows: SheetRow[]; assets: boolean; compare: boolean }) {
  const cell = 'py-1 pl-3 text-right whitespace-nowrap'
  return (
    <table aria-label={title} className="w-full max-w-5xl text-left">
      <thead>
        <tr className="border-b border-slate-300 text-slate-600">
          <th className="w-10 py-1.5 pr-2 font-medium">Réf.</th>
          <th className="py-1.5 pr-3 font-semibold text-slate-900">{title}</th>
          {assets && <th className="w-32 pl-3 text-right font-medium">Brut</th>}
          {assets && <th className="w-36 pl-3 text-right font-medium">Amortissements et dépréciations</th>}
          <th className="w-32 pl-3 text-right font-medium">Net</th>
          {compare && <th className="w-36 pl-3 text-right font-medium">Net, fin de l’année précédente</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.code} className={`border-b border-slate-100 ${r.is_total ? 'bg-slate-50 font-semibold' : ''}`}>
            <td className="py-1 pr-2 text-slate-600">{mark(r.code)}</td>
            <td className="py-1 pr-3">{r.label}</td>
            {assets && <td className={cell}>{amountText(r.gross)}</td>}
            {assets && <td className={cell}>{amountText(r.reduction)}</td>}
            <td className={cell}>{r.is_total ? formatNumber(r.net) : amountText(r.net)}</td>
            {compare && <td className={cell}>{amountText(r.previous_net ?? 0)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Sheet({ rows, date, all }: { rows: SheetRow[]; date: string; all: boolean }) {
  const shown = shownRows(rows, amounts, all)
  const compare = rows.some((r) => r.previous_net !== null)
  const net = (code: string) => rows.find((r) => r.code === code)?.net ?? 0
  const result = net('CJ')
  return (
    <>
      <ReportActions onCsv={() => saveCsv(`bilan-${date}`, [
        ['Partie', (r) => (r.side === 'ASSETS' ? 'Actif' : 'Passif')], ['Réf.', (r) => mark(r.code)], ['Poste', (r) => r.label], ['Brut', (r) => r.gross],
        ['Amortissements et dépréciations', (r) => r.reduction], ['Net', (r) => r.net], ['Net, fin de l’année précédente', (r) => r.previous_net],
      ], shownRows(rows, amounts, true))} />
      {net('BZ') !== net('DZ') && <ErrorText>L’actif et le passif ne sont pas égaux. Prévenez l’administrateur.</ErrorText>}
      <ReportSheet title="Bilan" period={`Au ${formatDate(date)}`}>
        <Side title="Actif (ce que la clinique possède)" assets compare={compare} rows={shown.filter((r) => r.side === 'ASSETS')} />
        <Side title="Passif (d’où vient l’argent)" assets={false} compare={compare} rows={shown.filter((r) => r.side === 'LIABILITIES')} />
        <p>Résultat depuis le début de l’année : <strong>{formatFcfa(Math.abs(result))}</strong> {result > 0 ? 'de bénéfice' : result < 0 ? 'de perte' : ''}</p>
      </ReportSheet>
    </>
  )
}

function BalanceSheet({ periods }: { periods: PeriodRow[] }) {
  const today = todayIso()
  const [date, setDate] = useState(lastDay(periods, today))
  const [all, setAll] = useState(false)
  const sheet = useBalanceSheet(date)
  const years = useYears()
  const ended = (years.data ?? []).filter((y) => y.end_date < today)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="Bilan au" type="date" className="w-44" value={date} onChange={(e) => setDate(e.target.value)} />
        {ended.map((y) => <button key={y.id} type="button" className="py-2 text-sm text-(--mod) underline" onClick={() => setDate(y.end_date)}>Fin {y.code}</button>)}
        <label className="flex gap-2 py-2 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Montrer aussi les lignes vides</label>
      </div>
      <p className="max-w-4xl text-sm text-slate-700">Une photo de la clinique à une date : ce qu’elle possède, et l’argent qui l’a payé. Seules les écritures validées comptent. Avant de l’envoyer à l’administration, faites-le relire par votre expert-comptable.</p>
      {!date ? <ErrorText>Indiquez une date.</ErrorText> : <Loaded query={sheet}>{(rows) => <Sheet rows={rows} date={date} all={all} />}</Loaded>}
    </div>
  )
}

/** Bilan à une date. */
export function BalanceSheetPage() {
  const periods = usePeriods()
  return <StatementsPage title="bilan"><Loaded query={periods}>{(p) => p.length === 0 ? <p>La comptabilité n’est pas encore démarrée.</p> : <BalanceSheet periods={p} />}</Loaded></StatementsPage>
}
