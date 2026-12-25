import { useState } from 'react'
import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { FORM, HrPage, Section } from '../components/Parts'
import { addMonths, monthOf, monthText, parseRate, ratesAt, ratesDraft, ratesValues, type RatesDraft } from '../components/payrollDisplay'
import { useSubmit } from '../components/useSubmit'
import { usePayrollRates, usePayrolls, useSavePayrollRates, useSetAccidentRate } from '../hooks/usePayroll'
import type { PayrollRates } from '../types'

const percent = (n: number) => `${String(n).replace('.', ',')} %`

/** Un taux ne se change qu'à partir d'un mois jamais payé. */
function MonthField({ months, value, onChange }: { months: string[]; value: string; onChange: (month: string) => void }) {
  return <SelectField label="À partir de la paie de" placeholder={null} value={value} options={months.map((m) => ({ value: m, label: monthText(m) }))} onChange={(e) => onChange(e.target.value)} />
}

const accidentAt = (rows: PayrollRates[], month: string) => String(ratesAt(rows, month)?.cnss_accident ?? '').replace('.', ',')

function AccidentForm({ months, rows, onDone }: { months: string[]; rows: PayrollRates[]; onDone: () => void }) {
  const [month, setMonth] = useState(months[0])
  const [rate, setRate] = useState(() => accidentAt(rows, months[0]))
  // Le champ montre toujours le taux en vigueur le mois choisi.
  const choose = (next: string) => { setMonth(next); setRate(accidentAt(rows, next)) }
  const save = useSetAccidentRate()
  const { error, submit } = useSubmit()
  const value = parseRate(rate)
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Taux des accidents du travail" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(value === null || value < 1 || value > 4 ? 'Le taux se situe entre 1 et 4 %.' : null, async () => { await save.mutateAsync({ month, rate: value as number }); onDone() })
    }}>
      <p className="text-sm">La CNSS donne ce taux à la clinique, entre 1 et 4 %, selon les risques du métier.</p>
      <div className="grid gap-3 sm:grid-cols-2"><MonthField months={months} value={month} onChange={choose} /><TextField label="Taux en %" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button><Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button></div>
    </form>
  )
}

const FIELDS: { key: Exclude<keyof RatesDraft, 'brackets'>; label: string }[] = [
  { key: 'cnss_employee', label: 'CNSS retraite, part de l’agent (%)' }, { key: 'cnss_employer', label: 'CNSS retraite, part de la clinique (%)' }, { key: 'cnss_family', label: 'CNSS, prestations familiales (%)' },
  { key: 'vps', label: 'VPS (%)' }, { key: 'tv_fee_march', label: 'Redevance de mars (francs)' }, { key: 'tv_fee_june', label: 'Redevance de juin (francs)' }, { key: 'tv_fee_above', label: 'Redevance due au-dessus d’un salaire imposable de (francs)' },
]

function RatesForm({ months, rows, onDone }: { months: string[]; rows: PayrollRates[]; onDone: () => void }) {
  const [month, setMonth] = useState(months[0])
  const [draft, setDraft] = useState(() => ratesDraft(ratesAt(rows, months[0]) as PayrollRates))
  // Partir des taux du mois choisi, sinon des taux prévus plus tard s'appliqueraient trop tôt.
  const choose = (next: string) => { setMonth(next); setDraft(ratesDraft(ratesAt(rows, next) as PayrollRates)) }
  const save = useSavePayrollRates()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  const setBracket = (index: number, change: Partial<RatesDraft['brackets'][number]>) => setDraft((d) => ({ ...d, brackets: d.brackets.map((b, i) => (i === index ? { ...b, ...change } : b)) }))
  return (
    <form noValidate aria-label="Taux de la paie" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const values = ratesValues(draft)
      void submit(typeof values === 'string' ? values : null, async () => { if (typeof values !== 'string') { await save.mutateAsync({ month, values }); onDone() } })
    }}>
      <p className="text-sm">Changez ces taux seulement avec un texte officiel ou l’avis de votre expert-comptable.</p>
      <MonthField months={months} value={month} onChange={choose} />
      <div className="grid gap-3 sm:grid-cols-2">{FIELDS.map((f) => <TextField key={f.key} label={f.label} inputMode="decimal" value={draft[f.key]} onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))} />)}</div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-(--mod)">Tranches de l’impôt sur les salaires</legend>
        {draft.brackets.map((b, i) => {
          const last = i === draft.brackets.length - 1
          return (
            <div key={i} className="flex flex-wrap items-end gap-3">
              {last ? <p className="w-56 pb-2 text-sm">Au-delà</p> : <TextField className="w-56" label={`Tranche ${i + 1} : jusqu’à (francs)`} inputMode="numeric" value={b.up_to} onChange={(e) => setBracket(i, { up_to: e.target.value })} />}
              <TextField className="w-40" label={last ? 'Dernier taux (%)' : `Taux ${i + 1} (%)`} inputMode="decimal" value={b.rate} onChange={(e) => setBracket(i, { rate: e.target.value })} />
              {!last && draft.brackets.length > 1 && <button type="button" className="pb-2 text-sm text-(--mod) underline" aria-label={`Retirer la tranche ${i + 1}`} onClick={() => setDraft((d) => ({ ...d, brackets: d.brackets.filter((_, k) => k !== i) }))}>Retirer</button>}
            </div>
          )
        })}
        {draft.brackets.length < 12 && <Button variant="outline" onClick={() => setDraft((d) => ({ ...d, brackets: [...d.brackets.slice(0, -1), { up_to: '', rate: '' }, ...d.brackets.slice(-1)] }))}>Ajouter une tranche</Button>}
      </fieldset>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button><Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button></div>
    </form>
  )
}

function RatesTable({ rates: r }: { rates: PayrollRates }) {
  const rows: [string, string][] = [
    ['CNSS retraite, part de l’agent', percent(r.cnss_employee)], ['CNSS retraite, part de la clinique', percent(r.cnss_employer)], ['CNSS, prestations familiales', percent(r.cnss_family)],
    ['CNSS, accidents du travail', r.cnss_accident === null ? 'à choisir' : percent(r.cnss_accident)], ['VPS', percent(r.vps)],
    ...r.its_brackets.map((b, i): [string, string] => [b.up_to === null ? `Impôt, au-delà de ${formatFcfa(r.its_brackets[i - 1]?.up_to ?? 0)}` : `Impôt, jusqu’à ${formatFcfa(b.up_to)}`, percent(b.rate)]),
    [`Redevance audiovisuelle, pour un salaire imposable de plus de ${formatFcfa(r.tv_fee_above)}`, `${formatFcfa(r.tv_fee_march)} en mars, ${formatFcfa(r.tv_fee_june)} en juin`],
  ]
  return <table aria-label={`Taux à partir de ${monthText(r.effective_month)}`} className="w-full max-w-3xl text-left text-sm"><tbody>{rows.map(([label, value]) => <tr key={label} className="border-b border-slate-100"><th scope="row" className="py-1.5 pr-3 font-normal">{label}</th><td className="py-1.5 text-right font-medium">{value}</td></tr>)}</tbody></table>
}

/** Taux de la paie, datés. Les RH choisissent celui des accidents du travail ; le directeur financier règle les autres. */
export function PayrollRatesPage() {
  const { user } = useAuth()
  const canPrepare = useCan('hr.prepare_payroll')
  const canValidate = useCan('hr.validate_payroll')
  const rates = usePayrollRates()
  const runs = usePayrolls(user?.facilityId ?? '')
  const [editing, setEditing] = useState<'ACCIDENT' | 'RATES' | null>(null)
  const current = monthOf(todayIso())
  const paid = runs.data?.filter((r) => r.status === 'VALIDATED').map((r) => r.month).sort().at(-1)
  const first = paid ? addMonths(paid, 1) : addMonths(current, -2)
  // Mois de la paie en cours, ou de la prochaine.
  const next = runs.data?.find((r) => r.status !== 'VALIDATED')?.month ?? (paid ? first : current)
  const months = Array.from({ length: 15 }, (_, i) => addMonths(first, i)).filter((m) => m <= addMonths(current, 12))
  return (
    <HrPage title="réglages de la paie">
      <div className="space-y-6">
        <p><Link to="/personnel/paie" className="text-sm text-(--mod) underline">Toutes les paies</Link></p>
        <Hint><p>Un nouveau taux s’applique à partir du mois choisi et ne change jamais une paie validée. Si une paie est en préparation, recalculez-la ensuite ; si elle est déjà envoyée, il faut d’abord la reprendre.</p></Hint>
        <Loaded query={rates}>
          {(rows) => {
            if (rows.length === 0) return <p className="text-slate-600">Vous ne pouvez pas lire ces taux, ou aucun n’est installé.</p>
            return (
              <>
                {ratesAt(rows, next)?.cnss_accident === null && <p className="max-w-4xl rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">Le taux des accidents du travail n’est pas encore choisi : sans lui, aucune paie ne se calcule.</p>}
                {runs.isError && <ErrorText>{runs.error.message}</ErrorText>}
                {runs.data && editing === null && (
                  <div className="flex flex-wrap gap-2">
                    {canPrepare && <Button variant="module" onClick={() => setEditing('ACCIDENT')}>Choisir le taux des accidents du travail</Button>}
                    {canValidate && <Button variant="outline" onClick={() => setEditing('RATES')}>Changer les autres taux</Button>}
                  </div>
                )}
                {editing === 'ACCIDENT' && <AccidentForm months={months} rows={rows} onDone={() => setEditing(null)} />}
                {editing === 'RATES' && <RatesForm months={months} rows={rows} onDone={() => setEditing(null)} />}
                {rows.map((r) => <Section key={r.id} id={`taux-${r.effective_month}`} title={`À partir de ${monthText(r.effective_month)}`}><RatesTable rates={r} /></Section>)}
              </>
            )
          }}
        </Loaded>
      </div>
    </HrPage>
  )
}
