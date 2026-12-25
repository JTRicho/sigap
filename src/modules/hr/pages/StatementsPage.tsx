import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { saveCsv } from '@/modules/accounting/components/csv'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { ReportActions } from '@/modules/accounting/components/Report'
import { ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { FORM, HrPage } from '../components/Parts'
import { monthText } from '../components/payrollDisplay'
import { cnssTotal, defaultPeriod, monthBase, periodsFor, statementGaps, sumRows, taxTotal, type Period, type StatementKind } from '../components/statementDisplay'
import { useSubmit } from '../components/useSubmit'
import { useSaveEmployerNumber, useStatement } from '../hooks/useStaffPay'
import type { PayrollStatement, StatementAmounts, StatementRow } from '../types'

const TITLES: Record<StatementKind, string> = { CNSS: 'État nominatif des salaires et des cotisations CNSS', TAX: 'État de l’impôt sur les salaires (ITS), de la redevance et du VPS', YEAR: 'État annuel des salaires' }

type Column = [label: string, value: (a: StatementAmounts) => number]
const COLUMNS: Record<StatementKind, Column[]> = {
  CNSS: [['Salaire soumis', (a) => a.social_base], ['Retraite, agent', (a) => a.cnss], ['Retraite, clinique', (a) => a.cnss_employer], ['Prestations familiales', (a) => a.cnss_family], ['Accidents du travail', (a) => a.cnss_accident], ['Total CNSS', cnssTotal]],
  TAX: [['Brut', (a) => a.gross], ['Base de l’impôt', (a) => a.tax_base], ['Impôt retenu', (a) => a.tax], ['Redevance', (a) => a.tv_fee], ['VPS, clinique', (a) => a.vps], ['Total à payer', taxTotal]],
  YEAR: [['Brut', (a) => a.gross], ['Base de l’impôt', (a) => a.tax_base], ['CNSS, agent', (a) => a.cnss], ['CNSS, clinique', (a) => a.cnss_employer + a.cnss_family + a.cnss_accident], ['Impôt retenu', (a) => a.tax], ['Redevance', (a) => a.tv_fee], ['VPS, clinique', (a) => a.vps]],
}
const CELL = 'py-1 pl-3 text-right whitespace-nowrap print:pl-1.5'

function Sheet({ statement: s, kind, period }: { statement: PayrollStatement; kind: StatementKind; period: Period }) {
  const months = kind === 'CNSS' && s.months.length > 1 ? s.months.map((m) => m.month) : []
  const total = sumRows(s.rows)
  const { employer: e } = s
  const number = (r: StatementRow) => (kind === 'CNSS' ? r.cnss_number : r.tax_id) ?? '—'
  return (
    <article className="sigap-print space-y-3 text-sm text-slate-900 print:text-[10px]">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-slate-800 pb-2">
        <div>
          <p className="font-semibold">{e.name}</p>
          {e.facility !== e.name && <p>{e.facility}</p>}
          <p>{[e.address, e.phone].filter(Boolean).join(', ')}</p>
          <p>{kind === 'CNSS' ? `Numéro d’employeur CNSS : ${e.cnss_number ?? '—'}` : `Numéro IFU : ${e.tax_id ?? '—'}`}</p>
        </div>
        <div className="text-right"><h2 className="text-base font-semibold print:text-sm">{TITLES[kind]}</h2><p className="font-medium">{period.label}</p><p className="text-xs text-slate-600">{s.rows.length} agent{s.rows.length > 1 ? 's' : ''}. Montants en FCFA. Édité le {formatDate(todayIso())}.</p></div>
      </header>
      <div className="overflow-x-auto print:overflow-visible">
        <table aria-label={TITLES[kind]} className="w-full text-left">
          <thead>
            <tr className="border-b border-slate-300 align-bottom text-slate-600">
              <th className="py-1.5 pr-3 font-medium">{kind === 'CNSS' ? 'N° CNSS' : 'N° IFU'}</th><th className="py-1.5 pr-3 font-medium">Agent</th>
              {kind === 'YEAR' && <th className="py-1.5 pr-3 font-medium">Bulletins</th>}
              {months.map((m) => <th key={m} className="py-1.5 pl-3 text-right font-medium print:pl-1.5">Soumis, {monthText(m).split(' ')[0]}</th>)}
              {COLUMNS[kind].map(([label]) => <th key={label} className="py-1.5 pl-3 text-right font-medium print:pl-1.5">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {s.rows.map((r) => (
              <tr key={r.employee_id} className="border-b border-slate-100">
                <td className="py-1 pr-3 whitespace-nowrap">{number(r)}</td>
                <td className="py-1 pr-3">{r.name} <span className="text-xs whitespace-nowrap text-slate-600 print:text-[9px]">{r.number}</span>{kind === 'YEAR' && <span className="block text-xs text-slate-600 print:text-[9px]">{r.position}, entrée le {formatDate(r.hire_date)}{r.departure_date && `, départ le ${formatDate(r.departure_date)}`}</span>}</td>
                {kind === 'YEAR' && <td className="py-1 pr-3">{r.by_month.length}</td>}
                {months.map((m) => <td key={m} className={CELL}>{formatNumber(monthBase(r, m))}</td>)}
                {COLUMNS[kind].map(([label, value]) => <td key={label} className={CELL}>{formatNumber(value(r))}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-400 font-semibold">
              <td className="py-1.5 pr-3" colSpan={kind === 'YEAR' ? 3 : 2}>Total</td>
              {months.map((m) => <td key={m} className={CELL}>{formatNumber(s.rows.reduce((sum, r) => sum + monthBase(r, m), 0))}</td>)}
              {COLUMNS[kind].map(([label, value]) => <td key={label} className={CELL}>{formatNumber(value(total))}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
    </article>
  )
}

function exportRows(s: PayrollStatement, kind: StatementKind, period: Period) {
  const months = kind === 'CNSS' && s.months.length > 1 ? s.months.map((m) => m.month) : []
  saveCsv(`etat-${kind === 'CNSS' ? 'cnss' : kind === 'TAX' ? 'impots' : 'annuel'}-${period.from.slice(0, 7)}${period.to !== period.from ? `-${period.to.slice(0, 7)}` : ''}`, [
    ['Matricule', (r) => r.number], ['Agent', (r) => r.name], ['N° CNSS', (r) => r.cnss_number], ['N° IFU', (r) => r.tax_id], ['Poste', (r) => r.position], ['Entrée', (r) => formatDate(r.hire_date)], ['Départ', (r) => (r.departure_date ? formatDate(r.departure_date) : '')],
    ['Bulletins', (r) => r.by_month.length], ...months.map((m): [string, (r: StatementRow) => number] => [`Soumis, ${monthText(m)}`, (r) => monthBase(r, m)]), ...COLUMNS[kind],
  ], s.rows)
}

/** Une personne sans salaire soumis, comme un stagiaire, n'a rien à faire sur l'état de la CNSS. */
const forKind = (s: PayrollStatement, kind: StatementKind): PayrollStatement => (kind === 'CNSS' ? { ...s, rows: s.rows.filter((r) => r.social_base > 0) } : s)

function EmployerNumber({ kind, current, onDone }: { kind: 'CNSS' | 'TAX'; current: string | null; onDone: () => void }) {
  const [number, setNumber] = useState(current ?? '')
  const save = useSaveEmployerNumber()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Numéro de la clinique" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(number.trim() ? null : 'Recopiez le numéro.', async () => { await save.mutateAsync({ kind, number }); onDone() })
    }}>
      <TextField label={kind === 'CNSS' ? 'Numéro d’employeur de la clinique à la CNSS' : 'Numéro IFU de la clinique'} maxLength={kind === 'CNSS' ? 40 : 30} value={number} onChange={(e) => setNumber(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer'}</Button><Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button></div>
    </form>
  )
}

/** États de la CNSS et des impôts à imprimer ou à envoyer. */
export function StatementsPage() {
  const { user } = useAuth()
  const notes = [useCan('hr.pay_salaries'), useCan('hr.prepare_payroll')].some(Boolean)
  const [kind, setKind] = useState<StatementKind>('CNSS')
  const [chosen, setChosen] = useState('')
  const [editing, setEditing] = useState(false)
  const periods = periodsFor(kind, todayIso())
  const period = periods.find((p) => p.value === chosen) ?? defaultPeriod(kind, todayIso())
  const query = useStatement(user?.facilityId ?? '', period.from, period.to)
  return (
    <HrPage title="états de la CNSS et des impôts">
      <div className="space-y-4">
        <Hint>
          <p>Ces états reprennent les paies validées. Imprimez-les, ou téléchargez-les pour Excel, puis recopiez les montants sur la déclaration officielle.</p>
          <p>CNSS : à payer dans les 15 jours après chaque mois à partir de 20 salariés, après chaque trimestre en dessous. Impôt et VPS : au plus tard le 10 du mois suivant. État annuel : au plus tard le 30 avril.</p>
          <p>Faites confirmer ces dates et le modèle attendu par votre expert-comptable avant le premier envoi.</p>
        </Hint>
        <ViewSwitch label="État à afficher" value={kind} onChange={(k) => { setKind(k); setChosen(''); setEditing(false) }} options={[{ value: 'CNSS', label: 'CNSS' }, { value: 'TAX', label: 'Impôt et VPS' }, { value: 'YEAR', label: 'Année entière' }]} />
        <SelectField className="max-w-xs" label="Période" placeholder={null} value={period.value} options={periods.map((p) => ({ value: p.value, label: p.label }))} onChange={(e) => setChosen(e.target.value)} />
        <Loaded query={query}>
          {(all) => {
            const s = forKind(all, kind)
            const [side, current] = kind === 'CNSS' ? ['CNSS' as const, s.employer.cnss_number] : ['TAX' as const, s.employer.tax_id]
            const what = kind === 'CNSS' ? 'numéro d’employeur' : 'numéro IFU de la clinique'
            const gaps = statementGaps(s, kind, todayIso())
            return (
              <>
                {gaps.length > 0 && <ul aria-label="À compléter" className="max-w-4xl list-disc space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-3 pl-7 text-sm text-amber-950">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>}
                {notes && (editing ? <EmployerNumber key={side} kind={side} current={current} onDone={() => setEditing(false)} />
                  : <Button variant="outline" onClick={() => setEditing(true)}>{current ? `Corriger le ${what}…` : `Noter le ${what}…`}</Button>)}
                {s.rows.length === 0 ? <p className="text-slate-600">Aucune paie validée sur cette période.</p> : (
                  <>
                    <ReportActions onCsv={() => exportRows(s, kind, period)} />
                    <Sheet statement={s} kind={kind} period={period} />
                  </>
                )}
              </>
            )
          }}
        </Loaded>
      </div>
    </HrPage>
  )
}
