import { Fragment, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatFullDayTime, todayIso } from '@/core/format/dates'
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
import { useOwnEmployee } from '../hooks/useHr'
import type { PayInput, PayInputKind, PayrollRun, Payslip } from '../types'

interface Person { value: string; label: string }

function InputForm({ runId, people, employeeId, onDone }: { runId: string; people: Person[]; employeeId: string; onDone: () => void }) {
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
        <SelectField label="Personne" placeholder="Choisir" value={draft.employeeId} options={people} onChange={(e) => set({ employeeId: e.target.value })} />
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

function Slips({ run, slips, canEdit, ownId, onAdd }: { run: PayrollRun; slips: Payslip[]; canEdit: boolean; ownId?: string; onAdd: (employeeId: string) => void }) {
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
                      <th scope="row" className="py-1.5 pr-3 font-normal"><button type="button" className="text-left font-medium text-(--mod) underline" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>{p.name}</button><span className="block text-xs text-slate-600">{p.position}</span></th>
                      {[gross, cnss, tax].map((n, i) => <td key={i} className="py-1.5 pr-3 text-right whitespace-nowrap">{formatNumber(n)}</td>)}<td className="py-1.5 pr-3 text-right font-semibold whitespace-nowrap">{formatNumber(net)}</td>
                      <td className="py-1.5 pr-3">{settled ? <Link to={`/personnel/bulletins/${s.id}`} className="text-(--mod) underline">{s.payslip_number}</Link> : (
                        <ul className="space-y-1">{s.issues.map((i) => <li key={i.code}>{i.blocking && <><Badge tone="red">À corriger</Badge> </>}{issueText(i)}</li>)}</ul>
                      )}</td>
                    </tr>
                    {open === s.id && <tr><td colSpan={6} className="bg-slate-50 p-2"><Detail slip={s} inputs={(inputs.data ?? []).filter((i) => i.employee_id === s.employee_id)} canEdit={canEdit && s.employee_id !== ownId} onAdd={() => onAdd(s.employee_id)} /></td></tr>}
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
  // La réponse ne vaut que pour le calcul affiché : un élément ajouté depuis, et il faut relire.
  const outcome = send.data && send.data.calculated_at === run.calculated_at ? send.data.result : null
  const toConfirm = outcome === 'TO_CONFIRM'
  const failed = [calculate, send, abandon].find((a) => a.isError)
  const reset = () => { calculate.reset(); send.reset(); abandon.reset() }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => { reset(); calculate.mutate(run.id) }}>{calculate.isPending ? 'Calcul…' : 'Recalculer'}</Button>
        <Button variant="module" disabled={pending} onClick={() => { reset(); send.mutate({ runId: run.id, confirmedAt: toConfirm ? run.calculated_at ?? undefined : undefined }) }}>{send.isPending ? 'Envoi…' : toConfirm ? 'J’ai vérifié : envoyer' : 'Envoyer au directeur financier'}</Button>
        {!leaving && <Button variant="outline" disabled={pending} onClick={() => { reset(); setLeaving(true) }}>Abandonner cette paie</Button>}
      </div>
      {leaving && (
        <div role="group" aria-label="Abandonner cette paie" className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3 text-sm">
          <p>Le calcul et les éléments ajoutés seront perdus. Vous pourrez rouvrir la paie de ce mois.</p>
          <div className="flex gap-2"><Button disabled={pending} onClick={() => { reset(); void abandon.mutateAsync(run.id).then(() => navigate('/personnel/paie'), () => undefined) }}>Abandonner</Button><Button variant="outline" disabled={pending} onClick={() => setLeaving(false)}>Revenir</Button></div>
        </div>
      )}
      {outcome === 'TO_FIX' && <ErrorText>{run.to_fix > 1 ? `${run.to_fix} bulletins sont à corriger` : 'Un bulletin est à corriger'} avant l’envoi : regardez la mention « À corriger » dans la liste.</ErrorText>}
      {toConfirm && <ErrorText>{run.to_check > 1 ? `${run.to_check} personnes ont` : 'Une personne a'} un point à vérifier dans la liste. Regardez, puis confirmez l’envoi.</ErrorText>}
      {failed && <ErrorText>{failed.error?.message}</ErrorText>}
      <p className="text-sm text-slate-600">Recalculez après une correction dans un contrat, un congé, une présence ou un réglage.{run.calculated_at && ` Dernier calcul : ${formatFullDayTime(run.calculated_at)}.`}</p>
    </div>
  )
}

const unfinished = (run: PayrollRun) => todayIso() < addMonths(run.month, 1)

function DecideActions({ run }: { run: PayrollRun }) {
  const validate = useValidatePayroll()
  const send = useReturnPayroll()
  const [step, setStep] = useState<'VALIDATE' | 'RETURN' | null>(null)
  // Ce que la personne lisait en ouvrant la validation : un nouvel envoi l'arrête.
  const [read, setRead] = useState<PayrollRun>(run)
  const go = (next: typeof step) => { validate.reset(); send.reset(); setRead(run); setStep(next) }
  if (step === 'RETURN') {
    return (
      <Reveal on={step}>
        <ReasonForm title="Renvoyer la paie" label="Ce qu’il faut corriger" placeholder="ex. prime de garde oubliée" submitLabel="Renvoyer" missing="Expliquez ce qu’il faut corriger." warning="La paie revient aux ressources humaines, qui liront votre message."
          onDone={() => go(null)} action={{ mutateAsync: (note) => send.mutateAsync({ runId: run.id, note }), isPending: send.isPending, error: send.error }} />
      </Reveal>
    )
  }
  if (step === 'VALIDATE' && read.submitted_at !== run.submitted_at) {
    return (
      <Reveal on="CHANGED">
        <div className="max-w-xl space-y-2"><ErrorText>Les ressources humaines viennent de renvoyer cette paie. Relisez les montants avant de valider.</ErrorText><Button variant="outline" onClick={() => go(null)}>Relire la paie</Button></div>
      </Reveal>
    )
  }
  if (step === 'VALIDATE') {
    return (
      <Reveal on={step}>
        <div role="group" aria-label="Valider la paie" className="max-w-xl space-y-2 rounded-sm border border-slate-300 p-3 text-sm">
          <p>Vous validez {read.employees} bulletin{read.employees > 1 ? 's' : ''}, pour un net à payer de <strong>{formatFcfa(read.net)}</strong>. La paie ne changera plus, et chacun pourra lire son bulletin.</p>
          {unfinished(run) && <p className="text-amber-950">Le mois n’est pas fini : ce qui change d’ici là passera dans la paie suivante.</p>}
          {read.to_check > 0 && <p className="text-amber-950">{read.to_check > 1 ? `${read.to_check} personnes ont` : 'Une personne a'} encore un point à vérifier.</p>}
          {validate.isError && <ErrorText>{validate.error.message}</ErrorText>}
          <div className="flex gap-2"><Button variant="module" disabled={validate.isPending} onClick={() => validate.mutate({ runId: run.id, netTotal: read.net, submittedAt: read.submitted_at ?? '' })}>{validate.isPending ? 'Validation…' : 'Valider'}</Button><Button variant="outline" disabled={validate.isPending} onClick={() => go(null)}>Revenir</Button></div>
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
  const canValidate = useCan('hr.validate_payroll')
  const { user } = useAuth()
  const own = useOwnEmployee(user?.userId ?? '')
  const slips = useRunPayslips(run.id, run.submitted_at)
  const gaps = usePayrollGaps(run.id)
  // Le compteur ramène au formulaire même si on redemande la même personne.
  const [adding, setAdding] = useState<{ id: string; count: number } | null>(null)
  const canEdit = canPrepare && run.status === 'DRAFT'
  const without = gaps.data?.filter((g) => g.reason === 'NO_CONTRACT') ?? []
  const left = gaps.data?.filter((g) => g.reason === 'LEFT') ?? []
  const people = (rows: Payslip[]): Person[] => [...rows.map((s) => ({ value: s.employee_id, label: s.data.identity.name })), ...left.map((g) => ({ value: g.employee_id, label: `${g.employee_name} (parti)` }))].filter((p) => p.value !== own.data?.id)
  const add = (id: string) => setAdding((a) => ({ id, count: (a?.count ?? 0) + 1 }))
  return (
    <div className="space-y-4">
      <p className="flex flex-wrap items-baseline gap-x-3"><strong className="text-lg">Paie de {monthText(run.month)}</strong><Badge tone={PAYROLL_TONES[run.status]}>{PAYROLL_STATUS[run.status]}</Badge></p>
      <dl className="grid max-w-4xl grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
        <Fact label="Agents">{String(run.employees)}</Fact><Fact label="Brut">{formatFcfa(run.gross)}</Fact><Fact label="Net à payer">{formatFcfa(run.net)}</Fact><Fact label="Coût total pour la clinique">{formatFcfa(run.gross + run.employer_cost)}</Fact>
      </dl>
      {run.submitted_at && <p className="text-sm">Envoyée par {run.submitted_by_name}, le {formatFullDayTime(run.submitted_at)}.{run.validated_at && ` Validée par ${run.validated_by_name}, le ${formatFullDayTime(run.validated_at)}.`}</p>}
      {run.status === 'DRAFT' && run.return_note && <p className="max-w-4xl rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">Renvoyée par le directeur financier : « {run.return_note} »</p>}
      {run.status !== 'VALIDATED' && unfinished(run) && <Hint><p>Le mois n’est pas fini : une absence ou des heures ajoutées après la validation passeront dans la paie suivante.</p></Hint>}
      {run.status !== 'VALIDATED' && gaps.isError && <ErrorText>{gaps.error.message}</ErrorText>}
      {run.status !== 'VALIDATED' && without.length > 0 && (
        <p className="max-w-4xl rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">Sans contrat accepté pendant une partie du mois, donc pas payés ces jours-là : {without.map((g) => g.employee_name).join(', ')}.</p>
      )}
      {canEdit && left.length > 0 && (
        <div className="max-w-4xl space-y-1 rounded-sm border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <p>Partis depuis leur dernière paie : {left.map((g) => g.employee_name).join(', ')}. S’il leur reste du congé non pris, ajoutez l’indemnité en prime.</p>
          <button type="button" className="text-(--mod) underline" onClick={() => add(left[0].employee_id)}>Ajouter un élément pour une personne partie</button>
        </div>
      )}
      {canEdit && <PrepareActions run={run} />}
      {canPrepare && run.status === 'SUBMITTED' && <Withdraw run={run} />}
      {run.can_validate && <DecideActions run={run} />}
      {canValidate && run.status === 'SUBMITTED' && !run.can_validate && <p className="max-w-4xl text-sm">Vous ne pouvez pas valider cette paie : soit vous avez aidé à la préparer, soit votre compte n’est relié à aucun dossier du personnel. Dans ce cas, demandez-le aux ressources humaines.</p>}
      <Loaded query={slips}>
        {(rows) => (
          <>
            {adding !== null && canEdit && <Reveal on={adding.count}><InputForm key={adding.id} runId={run.id} people={people(rows)} employeeId={adding.id} onDone={() => setAdding(null)} /></Reveal>}
            <Slips run={run} slips={rows} canEdit={canEdit} ownId={own.data?.id} onAdd={add} />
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
        <Loaded query={query}>{(runs) => { const run = runs.find((r) => r.id === runId); return run ? <Run key={run.status} run={run} /> : <p className="text-slate-600">Cette paie est introuvable, ou elle a été abandonnée.</p> }}</Loaded>
      </div>
    </HrPage>
  )
}
