import { useState } from 'react'
import { Link } from 'react-router'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { SelectField } from '@/core/ui/SelectField'
import { csvDateOf, csvDateTimeOf } from '@/modules/pharmacy/components/reportUtils'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { amountText, lastDay, monthLabel, periodProblem, periodText } from '../components/accountingDisplay'
import { saveCsv } from '../components/csv'
import { Loaded } from '../components/Parts'
import { PeriodFields } from '../components/PeriodFields'
import { ReportActions, ReportSheet, StatementsPage } from '../components/Report'
import { useJournalLines, useJournals, useJournalTotals, usePeriods } from '../hooks/useAccounting'
import type { JournalLine, JournalTotal, PeriodRow } from '../types'

/** Au-delà, l'écran serait trop long à afficher : le fichier contient tout. */
export const SHOWN_LINES = 2000

function Totals({ rows }: { rows: JournalTotal[] }) {
  const cell = 'py-1 pl-3 text-right whitespace-nowrap'
  const months = new Set(rows.map((r) => r.month)).size
  return (
    <table aria-label="Totaux des journaux" className="w-full max-w-3xl text-left">
      <thead>
        <tr className="border-b border-slate-300 text-slate-600">
          <th className="py-1.5 pr-3 font-semibold text-slate-900">Totaux des journaux</th>
          <th className="py-1.5 pr-3 font-medium">Mois</th>
          <th className="pl-3 text-right font-medium">Écritures</th>
          <th className="pl-3 text-right font-medium">Débit</th>
          <th className="pl-3 text-right font-medium">Crédit</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.month}-${r.journal_code}`} className="border-b border-slate-100">
            <td className="py-1 pr-3">{r.journal_code} {r.journal_name}</td>
            <td className="py-1 pr-3">{monthLabel(r.month)}</td>
            <td className={cell}>{formatNumber(r.entries)}</td>
            <td className={cell}>{formatNumber(r.debit)}</td>
            <td className={cell}>{formatNumber(r.credit)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <td className="py-1.5 pr-3" colSpan={2}>Total{months > 1 && ` de ${months} mois`}</td>
          {(['entries', 'debit', 'credit'] as const).map((k) => <td key={k} className={cell}>{formatNumber(rows.reduce((sum, r) => sum + r[k], 0))}</td>)}
        </tr>
      </tfoot>
    </table>
  )
}

function Lines({ rows }: { rows: JournalLine[] }) {
  return (
    <table aria-label="Livre-journal" className="w-full text-left">
      <thead>
        <tr className="border-b border-slate-300 text-slate-600">
          <th className="py-1.5 pr-3 font-medium">Date</th>
          <th className="py-1.5 pr-3 font-medium">Écriture</th>
          <th className="py-1.5 pr-3 font-medium">Pièce</th>
          <th className="py-1.5 pr-3 font-medium">Compte</th>
          <th className="py-1.5 pr-3 font-medium">Libellé</th>
          <th className="pl-3 text-right font-medium">Débit</th>
          <th className="pl-3 text-right font-medium">Crédit</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          // La date, le numéro et la pièce ne s'écrivent qu'à la première ligne d'une écriture.
          const first = rows[i - 1]?.entry_id !== r.entry_id
          return (
            <tr key={`${r.entry_id}-${r.line_number}`} className={`align-top ${first ? 'border-t border-slate-300' : ''}`}>
              <td className="py-1 pr-3 whitespace-nowrap">{first && formatDate(r.entry_date)}</td>
              <td className="py-1 pr-3 whitespace-nowrap">{first && <><Link className="text-(--mod) underline" to={`/comptabilite/ecritures/${r.entry_id}`}>{r.entry_number}</Link><div className="text-xs text-slate-600">validée le {formatDayTime(r.posted_at)}</div></>}</td>
              <td className="py-1 pr-3">{first && <>{r.document_reference}{r.document_date !== r.entry_date && <div className="text-xs text-slate-600">du {formatDate(r.document_date)}</div>}</>}</td>
              <td className="py-1 pr-3"><span className="font-medium">{r.account_number}</span> {r.account_name}{r.auxiliary_name && <div className="text-xs text-slate-600">{r.auxiliary_name}</div>}</td>
              <td className="py-1 pr-3">{r.description}</td>
              <td className="py-1 pl-3 text-right whitespace-nowrap">{amountText(r.debit)}</td>
              <td className="py-1 pl-3 text-right whitespace-nowrap">{amountText(r.credit)}</td>
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr className="border-t border-slate-300 font-semibold">
          <td className="py-1.5 pr-3" colSpan={5}>Total des lignes ci-dessus</td>
          <td className="py-1.5 pl-3 text-right whitespace-nowrap">{formatNumber(rows.reduce((sum, r) => sum + r.debit, 0))}</td>
          <td className="py-1.5 pl-3 text-right whitespace-nowrap">{formatNumber(rows.reduce((sum, r) => sum + r.credit, 0))}</td>
        </tr>
      </tfoot>
    </table>
  )
}

function JournalReport({ periods }: { periods: PeriodRow[] }) {
  const today = lastDay(periods, todayIso())
  const [dates, setDates] = useState({ from: `${today.slice(0, 7)}-01`, to: today })
  const [journalId, setJournalId] = useState('')
  const journals = useJournals()
  const problem = periodProblem(dates.from, dates.to)
  const lines = useJournalLines({ ...dates, journalId }, problem === null)
  const totals = useJournalTotals(dates, problem === null)
  const journal = journals.data?.find((j) => j.id === journalId)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <PeriodFields {...dates} onChange={setDates} />
        <SelectField label="Journal" className="w-56" placeholder="Tous" value={journalId} onChange={(e) => setJournalId(e.target.value)}
          options={(journals.data ?? []).map((j) => ({ value: j.id, label: `${j.code} ${j.name}` }))} />
      </div>
      <p className="max-w-4xl text-sm text-slate-700">Toutes les écritures validées, dans l’ordre des dates, avec le jour et l’heure de leur validation. Les soldes de départ et la clôture de l’année y figurent, contrairement aux mouvements de la balance. La loi demande de garder ce livre dix ans.</p>
      {problem ? <ErrorText>{problem}</ErrorText> : (
        <Loaded query={lines}>
          {(rows) => rows.length === 0 ? <p className="text-slate-600">Aucune écriture validée sur cette période.</p> : (
            <>
              <ReportActions onCsv={() => saveCsv(`livre-journal-${journal ? `${journal.code.toLowerCase()}-` : ''}${dates.from}-${dates.to}`, [
                ['Date comptable', (r) => csvDateOf(r.entry_date)], ['Validée le', (r) => csvDateTimeOf(r.posted_at)], ['Journal', (r) => r.journal_code], ['Écriture', (r) => r.entry_number],
                ['Date de la pièce', (r) => csvDateOf(r.document_date)], ['Pièce', (r) => r.document_reference], ['Compte', (r) => r.account_number], ['Nom du compte', (r) => r.account_name],
                ['Tiers', (r) => r.auxiliary_name], ['Libellé', (r) => r.description], ['Débit', (r) => r.debit], ['Crédit', (r) => r.credit],
              ], rows)} />
              <ReportSheet title={journal ? `Livre-journal : ${journal.name.toLowerCase()}` : 'Livre-journal'} period={periodText(dates.from, dates.to)}>
                {rows.length > SHOWN_LINES && <ErrorText>{`Seules les ${formatNumber(SHOWN_LINES)} premières lignes sur ${formatNumber(rows.length)} sont affichées et imprimées. Le fichier pour Excel contient tout ; pour imprimer, choisissez une période plus courte.`}</ErrorText>}
                <Lines rows={rows.slice(0, SHOWN_LINES)} />
                <Loaded query={totals}>{(t) => <Totals rows={journal ? t.filter((r) => r.journal_code === journal.code) : t} />}</Loaded>
              </ReportSheet>
            </>
          )}
        </Loaded>
      )}
    </div>
  )
}

/** Livre-journal : toutes les écritures validées, dans l'ordre. */
export function JournalPage() {
  const periods = usePeriods()
  return <StatementsPage title="livre-journal"><Loaded query={periods}>{(p) => p.length === 0 ? <p>La comptabilité n’est pas encore démarrée.</p> : <JournalReport periods={p} />}</Loaded></StatementsPage>
}
