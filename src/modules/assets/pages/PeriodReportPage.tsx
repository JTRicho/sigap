import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { SelectField } from '@/core/ui/SelectField'
import { amountText } from '@/modules/accounting/components/accountingDisplay'
import { saveCsv } from '@/modules/accounting/components/csv'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { ReportActions, ReportSheet } from '@/modules/accounting/components/Report'
import { useYears } from '@/modules/accounting/hooks/useAccounting'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { DISPOSAL_LABELS } from '../components/assetDisplay'
import { AssetsPage } from '../components/Parts'
import { accumulatedEnd, byAccount, costEnd, ledgerGaps, sumAmounts, type AccountGroup, type Amounts } from '../components/periodReport'
import { usePeriodReport } from '../hooks/useAssets'
import type { PeriodAsset, PeriodDisposal, PeriodReport } from '../types'

const CELL = 'py-1 pl-3 text-right whitespace-nowrap'

function Table({ title, headers, groups, amounts, detail }: { title: string; headers: string[]; groups: AccountGroup[]; amounts: (r: Amounts) => number[]; detail: boolean }) {
  const cells = (r: Amounts, total = false) => amounts(r).map((v, n) => <td key={headers[n]} className={CELL}>{total ? formatNumber(v) : amountText(v)}</td>)
  return (
    <table aria-label={title} className="w-full max-w-5xl text-left">
      <thead>
        <tr className="border-b border-slate-300 text-slate-600">
          <th className="py-1.5 pr-3 font-semibold text-slate-900">{title}</th>
          {headers.map((h) => <th key={h} className="w-32 pl-3 text-right font-medium print:w-20 print:pl-1">{h}</th>)}
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.number}>
          <tr className={`border-b border-slate-100 ${detail ? 'bg-slate-50 font-semibold' : ''}`}><td className="py-1 pr-3">{g.number} {g.name}</td>{cells(g.total)}</tr>
          {detail && g.rows.map((a) => <tr key={a.asset_id} className="border-b border-slate-100"><td className="py-1 pr-3 pl-4"><span className="whitespace-nowrap">{a.asset_number}</span> {a.name}</td>{cells(a)}</tr>)}
        </tbody>
      ))}
      <tfoot><tr className="border-t border-slate-400 font-semibold"><td className="py-1.5 pr-3">Total</td>{cells(sumAmounts(groups.map((g) => g.total)), true)}</tr></tfoot>
    </table>
  )
}

const result = (d: PeriodDisposal) => d.price - d.cost + d.accumulated

function Disposals({ rows }: { rows: PeriodDisposal[] }) {
  if (rows.length === 0) return null
  const sum = (of: (d: PeriodDisposal) => number) => formatNumber(rows.reduce((total, d) => total + of(d), 0))
  return (
    <table aria-label="Biens sortis dans l’année" className="w-full max-w-5xl text-left">
      <thead>
        <tr className="border-b border-slate-300 text-slate-600">
          <th className="py-1.5 pr-3 font-semibold text-slate-900">Biens sortis dans l’année</th>
          <th className="py-1.5 pr-3 font-medium">Sortie</th>
          {['Valeur d’achat', 'Amorti', 'Valeur nette', 'Prix de vente', 'Gain ou perte'].map((h) => <th key={h} className="w-28 pl-3 text-right font-medium print:w-20 print:pl-1">{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((d) => (
          <tr key={d.disposal_id} className="border-b border-slate-100">
            <td className="py-1 pr-3"><span className="whitespace-nowrap">{d.asset_number}</span> {d.name}</td>
            <td className="py-1 pr-3">{DISPOSAL_LABELS[d.disposal_type]}, {formatDate(d.disposal_date)}{d.is_reversal && ', annulée cette année'}</td>
            {[d.cost, d.accumulated, d.cost - d.accumulated, d.price, result(d)].map((v, n) => <td key={n} className={CELL}>{amountText(v)}</td>)}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-slate-400 font-semibold"><td className="py-1.5 pr-3" colSpan={2}>Total</td>{[(d: PeriodDisposal) => d.cost, (d: PeriodDisposal) => d.accumulated, (d: PeriodDisposal) => d.cost - d.accumulated, (d: PeriodDisposal) => d.price, result].map((of, n) => <td key={n} className={CELL}>{sum(of)}</td>)}</tr>
      </tfoot>
    </table>
  )
}

function exportAssets(rows: PeriodAsset[], year: string) {
  saveCsv(`tableau-immobilisations-${year}`, [
    ['Compte', (a) => a.account_number], ['Nom du compte', (a) => a.account_name], ['Numéro', (a) => a.asset_number], ['Bien', (a) => a.name], ['Famille', (a) => a.category_name],
    ['Achat', (a) => formatDate(a.acquisition_date)], ['Mise en service', (a) => formatDate(a.in_service_date)], ['Valeur au début', (a) => a.cost_start], ['Entrées', (a) => a.cost_in], ['Sorties', (a) => a.cost_out],
    ['Valeur à la fin', costEnd], ['Amorti au début', (a) => a.accumulated_start], ['Amortissement de l’année', (a) => a.accumulated_in], ['Amortissement des biens sortis', (a) => a.accumulated_out],
    ['Amorti à la fin', accumulatedEnd], ['Valeur nette à la fin', (a) => costEnd(a) - accumulatedEnd(a)],
  ], rows)
}

function Report({ report, year }: { report: PeriodReport; year: string }) {
  const [detail, setDetail] = useState(false)
  const groups = byAccount(report.assets)
  const gaps = ledgerGaps(report)
  const running = `${year}-12-31` > todayIso()
  if (report.assets.length === 0) return <p className="text-slate-600">Aucun bien au registre pour cette année.</p>
  return (
    <div className="space-y-4">
      <ReportActions onCsv={() => exportAssets(report.assets, year)}>
        <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={detail} onChange={(e) => setDetail(e.target.checked)} /> Montrer chaque bien</label>
      </ReportActions>
      {gaps.length > 0 && (
        <Hint>
          <p>Le registre et la comptabilité ne sont pas d’accord à la fin de cette période :</p>
          <ul className="list-disc pl-5">{gaps.map((g) => <li key={g.number}>{g.number} {g.name} : {formatNumber(Math.abs(g.register))} au registre, {formatNumber(Math.abs(g.ledger))} en comptabilité.</li>)}</ul>
          <p>Un achat attend peut-être sa fiche, ou une fiche sa validation. Voyez le <Link className="text-(--mod) underline" to="/immobilisations/controle">contrôle avec la comptabilité</Link>.</p>
        </Hint>
      )}
      <ReportSheet title="Immobilisations et amortissements" period={`Du 01/01/${year} au 31/12/${year}${running ? ' (année en cours)' : ''}`}>
        <Table title="Valeurs d’achat" headers={['Au début', 'Entrées', 'Sorties', 'À la fin']} groups={groups} detail={detail} amounts={(r) => [r.cost_start, r.cost_in, r.cost_out, costEnd(r)]} />
        <Table title="Amortissements" headers={['Au début', 'De l’année', 'Des biens sortis', 'À la fin', 'Valeur nette']} groups={groups} detail={detail}
          amounts={(r) => [r.accumulated_start, r.accumulated_in, r.accumulated_out, accumulatedEnd(r), costEnd(r) - accumulatedEnd(r)]} />
        <Disposals rows={report.disposals} />
        {report.excluded.length > 0 && <p className="text-xs text-slate-600">Au bilan, mais pas dans ce tableau : {report.excluded.map((e) => `${e.account_number} ${e.account_name}, ${formatNumber(e.balance)}`).join(' ; ')}.</p>}
        <p className="text-xs text-slate-600">Chaque mouvement compte à la date de son écriture en comptabilité.{running && ' L’amortissement des mois à venir n’est pas compris.'}</p>
      </ReportSheet>
    </div>
  )
}

/** Tableau annuel des immobilisations et des amortissements, à joindre aux états de fin d'année. */
export function PeriodReportPage() {
  const { user } = useAuth()
  const years = useYears()
  const current = todayIso().slice(0, 4)
  const codes = [...new Set([current, ...(years.data ?? []).map((y) => y.code)])].sort().reverse()
  const [year, setYear] = useState(current)
  const report = usePeriodReport(user?.facilityId ?? '', `${year}-01-01`, `${year}-12-31`)
  return (
    <AssetsPage title="tableaux de l’année">
      <div className="space-y-4">
        <SelectField label="Année" className="w-36" value={year === current ? '' : year} placeholder={current} options={codes.filter((c) => c !== current).map((c) => ({ value: c, label: c }))} onChange={(e) => setYear(e.target.value || current)} />
        <Loaded query={report}>{(data) => <Report key={year} report={data} year={year} />}</Loaded>
      </div>
    </AssetsPage>
  )
}
