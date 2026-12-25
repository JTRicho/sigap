import { Fragment, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { formatFcfa, formatNumber } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { options } from '../components/hrDisplay'
import { Fact, FORM, HrPage, Reveal } from '../components/Parts'
import { addMonths, checkPayInput, INPUT_HELP, INPUT_LABELS, issueText, monthText, parseSigned, PAYROLL_STATUS, PAYROLL_TONES } from '../components/payrollDisplay'
import { PayLines } from '../components/PayslipSheet'
import { useSubmit } from '../components/useSubmit'
import {
  useAddPayInput, useCalculatePayroll, useCancelPayroll, usePayInputs, usePayrollGaps, usePayrolls, useRemovePayInput, useReturnPayroll, useRunPayslips, useSubmitPayroll, useValidatePayroll, useWithdrawPayroll,
} from '../hooks/usePayroll'
import type { PayInput, PayInputKind, PayrollRun, Payslip } from '../types'

function InputForm({ runId, slips, employeeId, onDone }: { runId: string; slips: Payslip[]; employeeId: string; onDone: () => void }) {
  const [draft, setDraft] = useState({ employeeId, kind: '', label: '', amount: '' })
  const add = useAddPayInput()
  const { error, submit } = useSubmit()
  const set = (change: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...change }))
  const message = error ?? add.error?.message
  return (
    <form noValidate aria-label="Ajouter un élément du mois" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkPayInput(draft), async () => {
        await add.mutateAsync({ runId, employeeId: draft.employeeId, kind: draft.kind as PayInputKind, label: draft.label, amount: parseSigned(draft.amount) as number })
        onDone()
      })
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Personne" placeholder="Choisir" value={draft.employeeId} options={slips.map((s) => ({ value: s.employee_id, label: s.data.identity.name }))} onChange={(e) => set({ employeeId: e.target.value })} />
        <SelectField label="Type" placeholder="Choisir" value={draft.kind} options={options(INPUT_LABELS)} onChange={(e) => set({ kind: e.target.value })} />
        <TextField label="Libellé sur le bulletin" maxLength={100} value={draft.label} placeholder="ex. Prime de fin d’année" onChange={(e) => set({ label: e.target.value })} />
        <TextField label="Montant en francs" inputMode="text" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
      </div>
      {draft.kind && <p className="text-sm text-slate-700">{INPUT_HELP[draft.kind as PayInputKind]}</p>}
      <p className="text-sm text-slate-700">Cet élément ne vaut que pour ce mois. Une prime de chaque mois, comme l’ancienneté, se met dans le contrat.</p>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={add.isPending}>{add.isPending ? 'Calcul…' : 'Ajouter'}</Button>{!add.isPending && <Button variant="outline" onClick={onDone}>Revenir</Button>}</div>
    </form>
  )
}

function Detail({ slip, inputs, canEdit, onAdd }: { slip: Payslip; inputs: PayInput[]; canEdit: boolean; onAdd: () => void }) {
  const remove = useRemovePayInput()
  return (
    <div className="max-w-3xl space-y-3 rounded-sm border border-slate-200 bg-white p-3">
      <PayLines data={slip.data} label={`Calcul de ${slip.data.identity.name}`} />
      {canEdit && inputs.length > 0 && (
        <ul aria-label={`Éléments ajoutés pour ${slip.data.identity.name}`} className="text-sm">
          {inputs.map((i) => (
            <li key={i.id} className="flex flex-wrap gap-x-3 border-b border-slate-100 py-1">
              <span>{INPUT_LABELS[i.kind]} : {i.label}, {formatFcfa(i.amount)}</span>
              <button type="button" className="ml-auto text-(--mod) underline disabled:opacity-60" disabled={remove.isPending} aria-label={`Retirer ${i.label}`} onClick={() => remove.mutate(i.id)}>Retirer</button>
            </li>
          ))}
        </ul>
      )}
      {remove.isError && <ErrorText>{remove.error.message}</ErrorText>}
      <div className="flex flex-wrap gap-3">
        {canEdit && <Button variant="outline" onClick={onAdd}>Ajouter un élément</Button>}
        <Link to={`/personnel/bulletins/${slip.id}`} className="self-center text-sm font-medium text-(--mod) underline">Voir le bulletin</Link>
      </div>
    </div>
  )
}

function Slips({ run, slips, canEdit, onAdd }: { run: PayrollRun; slips: Payslip[]; canEdit: boolean; onAdd: (employeeId: string) => void }) {
  const [view, setView] = useState<'ALL' | 'CHECK'>('ALL')
  const [open, setOpen] = useState<string | null>(null)
  const inputs = usePayInputs(run.id)
  const rows = view === 'ALL' ? slips : slips.filter((s) => s.issues.length > 0)
  const settled = run.status === 'VALIDATED'
  return (
    <div className="space-y-3">
      {!settled && <div className="flex"><ViewSwitch label="Bulletins affichés" value={view} options={[{ value: 'ALL', label: `Tous (${slips.length})` }, { value: 'CHECK', label: `À vérifier (${slips.filter((s) => s.issues.length > 0).length})` }]} onChange={setView} /></div>}
      {inputs.isError && <ErrorText>{inputs.error.message}</ErrorText>}
      {rows.length === 0 ? <p className="text-slate-600">{view === 'CHECK' ? 'Rien à vérifier.' : 'Aucun agent n’a de contrat de salarié accepté pour ce mois.'}</p> : (
        <div className="overflow-x-auto">
          <table aria-label="Bulletins" className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-slate-600"><th className="py-2 pr-3 font-medium">Personne</th>{['Brut', 'CNSS', 'Impôt', 'Net à payer'].map((h) => <th key={h} className="py-2 pr-3 text-right font-medium">{h}</th>)}<th className="py-2 pr-3 font-medium">{settled ? 'Bulletin' : 'À vérifier'}</th></tr></thead>
            <tbody>
              {rows.map((s) => {
                const { identity: p, gross, cnss, tax, net } = s.data
                return (
                  <Fragment key={s.id}>
                    <tr className="border-b border-slate-100 align-top">
                      <td className="py-1.5 pr-3"><button type="button" className="text-left font-medium text-(--mod) underline" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>{p.name}</button><span className="block text-xs text-slate-600">{p.position}</span></td>
                      {[gross, cnss, tax].map((n, i) => <td key={i} className="py-1.5 pr-3 text-right whitespace-nowrap">{formatNumber(n)}</td>)}<td className="py-1.5 pr-3 text-right font-semibold whitespace-nowrap">{formatNumber(net)}</td>
                      <td className="py-1.5 pr-3">{settled ? <Link to={`/personnel/bulletins/${s.id}`} className="text-(--mod) underline">{s.payslip_number}</Link> : (
                        <ul className="space-y-1">{s.issues.map((i) => <li key={i.code}>{i.blocking && <><Badge tone="red">À corriger</Badge> </>}{issueText(i)}</li>)}</ul>
                      )}</td>
                    </tr>
                    {open === s.id && <tr><td colSpan={6} className="bg-slate-50 p-2"><Detail slip={s} inputs={(inputs.data ?? []).filter((i) => i.employee_id === s.employee_id)} canEdit={canEdit} onAdd={() => onAdd(s.employee_id)} /></td></tr>}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function PrepareActions({ run }: { run: PayrollRun }) {
  const calculate = useCalculatePayroll()
  const send = useSubmitPayroll()
  const abandon = useCancelPayroll()
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)
  const pending = calculate.isPending || send.isPending || abandon.isPending
  const toConfirm = send.error instanceof ServiceError && send.error.hint === 'CONFIRM_WARNINGS'
  const failed = [calculate, send, abandon].find((a) => a.isError)
  const reset = () => { calculate.reset(); send.reset(); abandon.reset() }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => { reset(); calculate.mutate(run.id) }}>{calculate.isPending ? 'Calcul…' : 'Recalculer'}</Button>
        <Button variant="module" disabled={pending} onClick={() => { reset(); send.mutate({ runId: run.id, confirmed: toConfirm }) }}>{send.isPending ? 'Envoi…' : toConfirm ? 'J’ai vérifié : envoyer' : 'Envoyer au directeur financier'}</Button>
        {!leaving && <Button variant="outline" disabled={pending} onClick={() => { reset(); setLeaving(true) }}>Abandonner cette paie</Button>}
      </div>
      {leaving && (
        <div role="group" aria-label="Abandonner cette paie" className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3 text-sm">
          <p>Le calcul et les éléments ajoutés seront perdus. Vous pourrez rouvrir la paie de ce mois.</p>
          <div className="flex gap-2"><Button disabled={pending} onClick={() => abandon.mutate(run.id, { onSuccess: () => navigate('/personnel/paie') })}>Abandonner</Button><Button variant="outline" disabled={pending} onClick={() => setLeaving(false)}>Revenir</Button></div>
        </div>
      )}
      {failed && <ErrorText>{failed.error?.message}</ErrorText>}
      <p className="text-sm text-slate-600">Recalculez après une correction dans un contrat, un congé, une présence ou un réglage.{run.calculated_at && ` Dernier calcul : ${formatDayTime(run.calculated_at)}.`}</p>
    </div>
  )
}

function DecideActions({ run }: { run: PayrollRun }) {
  const validate = useValidatePayroll()
  const send = useReturnPayroll()
  const [step, setStep] = useState<'VALIDATE' | 'RETURN' | null>(null)
  const go = (next: typeof step) => { validate.reset(); send.reset(); setStep(next) }
  if (step === 'RETURN') {
    return (
      <Reveal on={step}>
        <ReasonForm title="Renvoyer la paie" label="Ce qu’il faut corriger" placeholder="ex. prime de garde oubliée" submitLabel="Renvoyer" missing="Expliquez ce qu’il faut corriger." warning="La paie revient aux ressources humaines, qui liront votre message."
          onDone={() => go(null)} action={{ mutateAsync: (note) => send.mutateAsync({ runId: run.id, note }), isPending: send.isPending, error: send.error }} />
      </Reveal>
    )
  }
  if (step === 'VALIDATE') {
    return (
      <Reveal on={step}>
        <div role="group" aria-label="Valider la paie" className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3 text-sm">
          <p>Vous validez {run.employees} bulletin{run.employees > 1 ? 's' : ''}, pour un net à payer de <strong>{formatFcfa(run.net)}</strong>. La paie ne changera plus, et chacun pourra lire son bulletin.</p>
          {validate.isError && <ErrorText>{validate.error.message}</ErrorText>}
          <div className="flex gap-2"><Button variant="module" disabled={validate.isPending} onClick={() => validate.mutate({ runId: run.id, netTotal: run.net })}>{validate.isPending ? 'Validation…' : 'Valider'}</Button><Button variant="outline" disabled={validate.isPending} onClick={() => go(null)}>Revenir</Button></div>
        </div>
      </Reveal>
    )
  }
  return <div className="flex gap-2"><Button variant="module" onClick={() => go('VALIDATE')}>Valider la paie</Button><Button variant="outline" onClick={() => go('RETURN')}>Renvoyer aux ressources humaines</Button></div>
}

function Withdraw({ run }: { run: PayrollRun }) {
  const withdraw = useWithdrawPayroll()
  return <div className="space-y-2"><Button variant="outline" disabled={withdraw.isPending} onClick={() => withdraw.mutate(run.id)}>Reprendre la paie pour la corriger</Button>{withdraw.isError && <ErrorText>{withdraw.error.message}</ErrorText>}</div>
}

function Run({ run }: { run: PayrollRun }) {
  const canPrepare = useCan('hr.prepare_payroll')
  const slips = useRunPayslips(run.id)
  const gaps = usePayrollGaps(run.id)
  const [adding, setAdding] = useState<string | null>(null)
  const canEdit = canPrepare && run.status === 'DRAFT'
  return (
    <div className="space-y-4">
      <p className="flex flex-wrap items-baseline gap-x-3"><strong className="text-lg">Paie de {monthText(run.month)}</strong><Badge tone={PAYROLL_TONES[run.status]}>{PAYROLL_STATUS[run.status]}</Badge></p>
      <dl className="grid max-w-4xl grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
        <Fact label="Agents">{String(run.employees)}</Fact><Fact label="Brut">{formatFcfa(run.gross)}</Fact><Fact label="Net à payer">{formatFcfa(run.net)}</Fact><Fact label="Coût total pour la clinique">{formatFcfa(run.gross + run.employer_cost)}</Fact>
      </dl>
      {run.submitted_at && <p className="text-sm">Envoyée par {run.submitted_by_name}, le {formatDayTime(run.submitted_at)}.{run.validated_at && ` Validée par ${run.validated_by_name}, le ${formatDayTime(run.validated_at)}.`}</p>}
      {run.status === 'DRAFT' && run.return_note && <p className="max-w-4xl rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">Renvoyée par le directeur financier : « {run.return_note} »</p>}
      {canEdit && todayIso() < addMonths(run.month, 1) && <Hint><p>Le mois n’est pas fini : une absence ou des heures ajoutées après la validation passeront dans la paie suivante.</p></Hint>}
      {run.status !== 'VALIDATED' && gaps.isError && <ErrorText>{gaps.error.message}</ErrorText>}
      {run.status !== 'VALIDATED' && (gaps.data?.length ?? 0) > 0 && (
        <p className="max-w-4xl rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">Sans contrat accepté pendant une partie du mois, donc pas payés ces jours-là : {gaps.data?.map((g) => g.employee_name).join(', ')}.</p>
      )}
      {canEdit && <PrepareActions run={run} />}
      {canPrepare && run.status === 'SUBMITTED' && <Withdraw run={run} />}
      {run.can_validate && <DecideActions run={run} />}
      <Loaded query={slips}>
        {(rows) => (
          <>
            {adding !== null && canEdit && <Reveal on={adding}><InputForm key={adding} runId={run.id} slips={rows} employeeId={adding} onDone={() => setAdding(null)} /></Reveal>}
            <Slips run={run} slips={rows} canEdit={canEdit} onAdd={setAdding} />
          </>
        )}
      </Loaded>
    </div>
  )
}

/** Une paie : bulletins, éléments du mois, envoi et validation. */
export function PayrollRunPage() {
  const { runId = '' } = useParams()
  const { user } = useAuth()
  const query = usePayrolls(user?.facilityId ?? '')
  return (
    <HrPage title="paie du mois">
      <div className="space-y-4">
        <p><Link to="/personnel/paie" className="text-sm text-(--mod) underline">Toutes les paies</Link></p>
        <Loaded query={query}>{(runs) => { const run = runs.find((r) => r.id === runId); return run ? <Run run={run} /> : <p className="text-slate-600">Cette paie est introuvable, ou elle a été abandonnée.</p> }}</Loaded>
      </div>
    </HrPage>
  )
}
