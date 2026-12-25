import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { addDays } from '@/modules/appointments/components/appointmentDisplay'
import { Hint, Loaded } from '@/modules/accounting/components/Parts'
import { Badge, ErrorText, ViewSwitch } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { formatFcfa } from '@/modules/purchasing/components/purchasingDisplay'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { PaymentBadge } from '@/modules/treasury/components/Parts'
import { accountOptions, accountsFor, METHOD_LABELS, REFERENCE_LABELS } from '@/modules/treasury/components/treasuryChecks'
import { useSettings } from '@/modules/accounting/hooks/useAccounting'
import { useTreasuryAccounts } from '@/modules/treasury/hooks/useTreasury'
import type { PaymentMethod } from '@/modules/treasury/types'
import { FORM, HrPage, Reveal } from '../components/Parts'
import { monthText } from '../components/payrollDisplay'
import { checkStaffPayment, DUE_LABELS, dueDetail, dueName, inView, methodsFor, readyLabel, staffNextStep, type PaymentsView, type StaffPaymentDraft } from '../components/staffPayDisplay'
import { useSubmit } from '../components/useSubmit'
import { useCancelStaffPayment, useCompleteStaffPayment, useDues, useRecordStaffPayment, useReturnStaffPaymentLine, useSettledDues, useSettleDues, useSignStaffPayment, useStaffPayments, useUnsettleDue } from '../hooks/useStaffPay'
import type { DueKind, SettledDue, StaffDue, StaffPayment, StaffPaymentLine } from '../types'

const KINDS: DueKind[] = ['SALARY', 'ADVANCE', 'CNSS', 'TAX']
const total = (rows: { amount: number }[]) => rows.reduce((sum, r) => sum + r.amount, 0)

function PrepareForm({ facilityId, kind, chosen, onDone }: { facilityId: string; kind: DueKind; chosen: StaffDue[]; onDone: () => void }) {
  const accounts = useTreasuryAccounts(facilityId)
  const [d, setD] = useState<StaffPaymentDraft>({ method: '', accountId: '', reference: '' })
  const [notes, setNotes] = useState('')
  // Un nouvel envoi du même contenu ne crée pas un second paiement ; un autre contenu, si.
  const [submissionId, renew] = useState(() => crypto.randomUUID())
  const record = useRecordStaffPayment()
  const { error, submit } = useSubmit()
  const set = (change: Partial<StaffPaymentDraft>) => { setD((x) => ({ ...x, ...change })); renew(crypto.randomUUID()); record.reset() }
  const options = accountOptions(accountsFor(d.method, accounts.data ?? []))
  const message = error ?? record.error?.message ?? accounts.error?.message
  return (
    <form noValidate aria-label="Préparer le paiement" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(checkStaffPayment(d, chosen), async () => {
        await record.mutateAsync({ facilityId, kind, targets: chosen.map((c) => c.target_id), method: d.method as PaymentMethod, accountId: d.method === 'CASH' ? null : d.accountId, reference: d.method === 'CASH' ? '' : d.reference, notes, submissionId })
        onDone()
      })
    }}>
      <p>À payer : <strong className="text-lg">{formatFcfa(total(chosen))}</strong>{(kind === 'SALARY' || kind === 'ADVANCE') && `, ${chosen.length} ligne${chosen.length > 1 ? 's' : ''}`}.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Moyen de paiement" placeholder="Choisir" value={d.method} options={methodsFor(kind).map((m) => ({ value: m, label: METHOD_LABELS[m] }))} onChange={(e) => set({ method: e.target.value as PaymentMethod | '', accountId: '' })} />
        {d.method !== '' && d.method !== 'CASH' && <SelectField label="Compte qui paie" placeholder="Choisir" value={d.accountId} options={options} onChange={(e) => set({ accountId: e.target.value })} />}
        {d.method !== '' && d.method !== 'CASH' && <TextField label={d.method === 'CHEQUE' ? REFERENCE_LABELS.CHEQUE : `${REFERENCE_LABELS[d.method]}, si vous l’avez déjà`} maxLength={60} value={d.reference} onChange={(e) => set({ reference: e.target.value })} />}
        <TextField label="Remarques" maxLength={300} value={notes} onChange={(e) => { setNotes(e.target.value); renew(crypto.randomUUID()) }} />
      </div>
      <p className="text-sm text-slate-600">{d.method === 'CASH' ? 'Le caissier verra ce bon et remettra l’argent depuis sa caisse.' : 'Le directeur financier ou le directeur signera ; les deux à partir du montant réglé dans les achats, ou si un paiement groupé les paie aussi.'}</p>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={record.isPending}>{record.isPending ? 'Envoi…' : 'Préparer le paiement'}</Button>
        <Button variant="outline" disabled={record.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

/** Payé avant le départ de la comptabilité : rien à écrire, mais la ligne ne doit plus rester à payer. */
function SettleForm({ facilityId, kind, chosen, startDate, onDone }: { facilityId: string; kind: DueKind; chosen: StaffDue[]; startDate: string; onDone: () => void }) {
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const settle = useSettleDues()
  const { error, submit } = useSubmit()
  const message = error ?? settle.error?.message
  return (
    <form noValidate aria-label="Déjà payé" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const problem = !date || date >= startDate ? `Indiquez une date d’avant le ${formatDate(startDate)}, départ de la comptabilité.` : !reason.trim() ? 'Indiquez comment c’était payé.' : null
      void submit(problem, async () => { await settle.mutateAsync({ facilityId, kind, targets: chosen.map((c) => c.target_id), paidOn: date, reason }); onDone() })
    }}>
      <p>Déjà payé : <strong>{formatFcfa(total(chosen))}</strong>. Aucune écriture ne passera : ce paiement est déjà dans les soldes de départ de la comptabilité.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Payé le" type="date" max={addDays(startDate, -1)} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label="Comment" placeholder="ex. virement du 28, relevé de banque" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={settle.isPending}>{settle.isPending ? 'Envoi…' : 'Noter comme déjà payé'}</Button><Button variant="outline" disabled={settle.isPending} onClick={onDone}>Revenir</Button></div>
    </form>
  )
}

function SettledRow({ due: d }: { due: SettledDue }) {
  const undo = useUnsettleDue()
  const { submit } = useSubmit()
  const what = `${d.employee_name ?? DUE_LABELS[d.kind]}, ${monthText(d.month)}`
  return (
    <li className="space-y-1 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="font-medium">{what}</span><span className="font-semibold whitespace-nowrap">{formatFcfa(d.amount)}</span><span>Payé le {formatDate(d.paid_on)} : {d.reason}</span>
        {d.can_undo && <Button variant="outline" aria-label={`Remettre à payer : ${what}`} disabled={undo.isPending} onClick={() => void submit(null, () => undo.mutateAsync(d.id))}>{undo.isPending ? 'Envoi…' : 'Remettre à payer'}</Button>}</div>
      <p className="text-xs text-slate-600">Noté par {d.recorded_by_name ?? '—'}, le {formatDayTime(d.recorded_at)}.</p>
      {undo.isError && <ErrorText>{undo.error.message}</ErrorText>}
    </li>
  )
}

function Settled({ facilityId }: { facilityId: string }) {
  const query = useSettledDues(facilityId)
  if (query.isError) return <ErrorText>Paiements d’avant la comptabilité : {query.error.message}</ErrorText>
  if (!query.data || query.data.length === 0) return null
  return (
    <details className="max-w-4xl">
      <summary className="cursor-pointer text-sm text-(--mod) underline">Payé avant la comptabilité ({query.data.length})</summary>
      <ul aria-label="Payé avant la comptabilité" className="divide-y divide-slate-200">{query.data.map((d) => <SettledRow key={d.id} due={d} />)}</ul>
    </details>
  )
}

/** Ce qui est dû, par sorte ; on coche, puis on prépare. */
function Dues({ facilityId, onPrepared }: { facilityId: string; onPrepared: () => void }) {
  const pays = useCan('hr.pay_salaries')
  const validates = useCan('accounting.validate')
  const query = useDues(facilityId)
  const settings = useSettings()
  const [kind, setKind] = useState<DueKind>('SALARY')
  const [checked, setChecked] = useState<string[]>([])
  const [form, setForm] = useState<'PAY' | 'SETTLE' | null>(null)
  const preparing = form !== null
  const startDate = settings.data?.start_date
  return (
    <Loaded query={query}>
      {(all) => {
        const rows = all.filter((d) => d.kind === kind)
        const payable = rows.filter((d) => !d.is_stopped)
        const chosen = payable.filter((d) => checked.includes(d.target_id))
        // Une paie d'avant le départ a pu être payée hors de SIGAP : le directeur financier le dit.
        const older = startDate !== undefined && kind !== 'ADVANCE' && rows.some((d) => d.month !== null && d.month < startDate)
        const settles = validates && older
        const ticks = pays || settles
        const everyone = payable.length > 0 && chosen.length === payable.length
        return (
          <div className="space-y-3">
            {pays && settings.data === null && <p className="text-sm text-red-800">La comptabilité n’est pas démarrée : aucun paiement ne peut être préparé. Le directeur financier la démarre dans « Comptabilité », « Mois et réglages ».</p>}
            <ViewSwitch label="Ce qui est à payer" value={kind} onChange={(k) => { setKind(k); setChecked([]); setForm(null) }}
              options={KINDS.map((k) => { const n = all.filter((d) => d.kind === k).length; return { value: k, label: n > 0 ? `${DUE_LABELS[k]} (${n})` : DUE_LABELS[k] } })} />
            {rows.length === 0 ? <p className="text-slate-600">Rien à payer ici : tout est payé ou en cours de paiement{kind === 'ADVANCE' ? ', ou aucune avance n’est accordée' : ', ou aucune paie n’est validée'}.</p> : (
              <>
                {preparing && <Reveal on={kind}>{form === 'PAY' ? <PrepareForm facilityId={facilityId} kind={kind} chosen={chosen} onDone={() => { setForm(null); setChecked([]); onPrepared() }} />
                  : <SettleForm facilityId={facilityId} kind={kind} chosen={chosen} startDate={startDate as string} onDone={() => { setForm(null); setChecked([]) }} />}</Reveal>}
                {pays && !preparing && <Button variant="module" disabled={chosen.length === 0} onClick={() => setForm('PAY')}>{chosen.length === 0 ? 'Cochez ce que vous payez' : `Préparer le paiement de ${formatFcfa(total(chosen))}`}</Button>}
                {older && pays && !validates && <p className="max-w-3xl text-sm text-slate-700">Déjà payé avant le {formatDate(startDate)}, départ de la comptabilité ? Ne le préparez pas : le directeur financier le note ici, dans « Paiements ».</p>}
                {settles && !preparing && <Button variant="outline" disabled={chosen.length === 0} onClick={() => setForm('SETTLE')}>{chosen.length === 0 ? `Cochez ce qui était payé avant le ${formatDate(startDate)}` : 'Déjà payé avant la comptabilité…'}</Button>}
                <table aria-label={DUE_LABELS[kind]} className="w-full max-w-3xl text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-600">
                      {ticks && <th className="w-8 py-2"><input type="checkbox" className="size-4" aria-label="Tout cocher" disabled={preparing} checked={everyone} onChange={() => setChecked(everyone ? [] : payable.map((r) => r.target_id))} /></th>}
                      <th className="py-2 pr-3 font-medium">{kind === 'SALARY' || kind === 'ADVANCE' ? 'Personne' : 'À payer'}</th><th className="py-2 pr-3 font-medium">Pour</th><th className="py-2 text-right font-medium">Montant</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.target_id} className="border-b border-slate-100">
                        {ticks && <td className="py-1.5"><input type="checkbox" className="size-4" aria-label={`${pays ? 'Payer' : 'Choisir'} ${dueName(r)}, ${dueDetail(r)}`} disabled={preparing || r.is_stopped} checked={!r.is_stopped && checked.includes(r.target_id)}
                          onChange={(e) => setChecked((c) => (e.target.checked ? [...c, r.target_id] : c.filter((x) => x !== r.target_id)))} /></td>}
                        <td className="py-1.5 pr-3">{dueName(r)}{r.employee_number && <span className="ml-2 text-xs text-slate-600">{r.employee_number}</span>}</td>
                        <td className="py-1.5 pr-3">{r.is_stopped ? <span className="text-red-800">Départ noté ou contrat fini : ne la payez pas, la direction l’annule dans « Avances ».</span> : dueDetail(r)}</td>
                        <td className="py-1.5 text-right whitespace-nowrap">{formatFcfa(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr className="font-semibold"><td colSpan={ticks ? 3 : 2} className="py-2">Total</td><td className="py-2 text-right whitespace-nowrap">{formatFcfa(total(rows))}</td></tr></tfoot>
                </table>
              </>
            )}
            <Settled facilityId={facilityId} />
          </div>
        )
      }}
    </Loaded>
  )
}

function CompleteForm({ payment: p, onDone }: { payment: StaffPayment; onDone: () => void }) {
  const [date, setDate] = useState(todayIso())
  const [reference, setReference] = useState(p.reference ?? '')
  const [feesText, setFeesText] = useState('')
  const complete = useCompleteStaffPayment()
  const { error, submit } = useSubmit()
  const message = error ?? complete.error?.message
  const label = REFERENCE_LABELS[p.method as 'CHEQUE']
  return (
    <form noValidate aria-label={`Noter le départ de ${p.payment_number}`} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const fees = feesText.trim() === '' ? 0 : parseWhole(feesText)
      const problem = !date ? 'Indiquez la date du paiement.' : !reference.trim() ? `Indiquez : ${label.toLowerCase()}.` : fees === null || fees > 1_000_000 ? 'Indiquez des frais en FCFA, sans virgule, 1 000 000 au plus.' : null
      void submit(problem, async () => { await complete.mutateAsync({ id: p.id, paidOn: date, reference, fees: fees as number }); onDone() })
    }}>
      <p className="text-sm">L’écriture passera ensuite toute seule en comptabilité, {p.kind === 'ADVANCE' ? 'au compte de l’agent' : 'sans aucun nom'}.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label="Date du paiement" type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label={label} value={reference} maxLength={60} readOnly={p.method === 'CHEQUE'} onChange={(e) => setReference(e.target.value)} />
        <TextField label="Frais pris en plus (FCFA, sinon vide)" inputMode="numeric" autoComplete="off" value={feesText} onChange={(e) => setFeesText(numberInput(e.target.value))} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={complete.isPending}>{complete.isPending ? 'Envoi…' : 'Le paiement est fait'}</Button><Button variant="outline" disabled={complete.isPending} onClick={onDone}>Revenir</Button></div>
    </form>
  )
}

/** La banque a rendu l'argent d'une seule personne. */
function ReturnForm({ payment: p, line, onDone }: { payment: StaffPayment; line: StaffPaymentLine; onDone: () => void }) {
  const [date, setDate] = useState(todayIso())
  const [reason, setReason] = useState('')
  const save = useReturnStaffPaymentLine()
  const { error, submit } = useSubmit()
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label={`Argent revenu de ${line.name}`} className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const problem = !date || date < (p.paid_on as string) || date > todayIso() ? `Indiquez une date entre le ${formatDate(p.paid_on as string)} et aujourd’hui.` : !reason.trim() ? 'Indiquez pourquoi l’argent est revenu.' : null
      void submit(problem, async () => { await save.mutateAsync({ lineId: line.id, returnedOn: date, reason }); onDone() })
    }}>
      <p className="text-sm">{formatFcfa(line.amount)} de {line.name} : l’argent est revenu sur le compte. Cette ligne redeviendra à payer ; les autres personnes restent payées.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Revenu le" type="date" min={p.paid_on ?? undefined} max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label="Pourquoi" placeholder="ex. numéro de compte faux" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2"><Button type="submit" variant="module" disabled={save.isPending}>{save.isPending ? 'Envoi…' : 'Enregistrer le retour'}</Button><Button variant="outline" disabled={save.isPending} onClick={onDone}>Revenir</Button></div>
    </form>
  )
}

function PaymentRow({ payment: p }: { payment: StaffPayment }) {
  const [open, setOpen] = useState<'REFUSE' | 'COMPLETE' | 'CANCEL' | null>(null)
  const sign = useSignStaffPayment()
  const cancel = useCancelStaffPayment()
  const { submit } = useSubmit()
  const [returning, setReturning] = useState<StaffPaymentLine | null>(null)
  const close = () => setOpen(null)
  const steps: [string, string | null, string | null][] = [['Préparé', p.recorded_by_name, p.recorded_at], ['Signé par le directeur financier', p.finance_name, p.finance_at], ['Signé par le directeur', p.direction_name, p.direction_at]]
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="font-mono text-sm">{p.payment_number}</span><span className="font-medium">{p.subject}</span><span className="font-semibold whitespace-nowrap">{formatFcfa(p.amount)}</span>{p.status === 'TO_PAY' ? <Badge tone="amber">{readyLabel(p)}</Badge> : <PaymentBadge status={p.status} />}
        <span className="text-sm text-slate-700">{METHOD_LABELS[p.method]}{p.account_name && `, ${p.account_name}`}{p.reference && `, n° ${p.reference}`}{p.fees > 0 && `, frais ${formatFcfa(p.fees)}`}</span>
      </div>
      {staffNextStep(p) && <p className="text-sm text-slate-700">{staffNextStep(p)}</p>}
      {p.paid_on && <p className="text-sm">Payé le {formatDate(p.paid_on)}{p.received_by && `, reçu par ${p.received_by}`}{p.paid_by_name && `, noté par ${p.paid_by_name}`}.</p>}
      {p.ended_at && <p className="text-sm">{p.status === 'REFUSED' ? 'Refusé' : 'Annulé'} par {p.ended_by_name ?? '—'} le {formatDayTime(p.ended_at)} : {p.end_reason}</p>}
      <details className="text-sm" open={p.can_sign || undefined}>
        <summary className="cursor-pointer text-(--mod) underline">Détail ({p.lines.length} ligne{p.lines.length > 1 ? 's' : ''}) et étapes</summary>
        <table aria-label={`Détail de ${p.payment_number}`} className="mt-2 w-full max-w-2xl text-left">
          <tbody>{p.lines.map((l, i) => <tr key={i} className="border-b border-slate-100"><td className="py-1 pr-3">{l.name ?? DUE_LABELS[p.kind]}{l.number && <span className="ml-2 text-xs text-slate-600">{l.number}</span>}</td><td className="py-1 pr-3">{l.month && monthText(l.month)}</td><td className="py-1 text-right whitespace-nowrap">{formatFcfa(l.amount)}</td>
            {p.status === 'PAID' && <td className="py-1 pl-3">{l.returned_on ? `Revenu le ${formatDate(l.returned_on)} : ${l.return_reason}` : l.can_return && returning === null && <Button variant="outline" aria-label={`Noter que l’argent de ${l.name} est revenu`} onClick={() => setReturning(l)}>Argent revenu…</Button>}</td>}</tr>)}</tbody>
        </table>
        <p className="mt-2 text-xs text-slate-600">{steps.filter(([, , at]) => at).map(([label, who, at]) => `${label} : ${who ?? '—'}, le ${formatDayTime(at as string)}.`).join(' ')}{p.notes && ` Remarques : ${p.notes}`}</p>
      </details>
      {returning && <ReturnForm payment={p} line={returning} onDone={() => setReturning(null)} />}
      {open === 'REFUSE' && <ReasonForm title={`Refuser ${p.payment_number}`} label="Motif du refus" placeholder="ex. attendre la fin du mois" submitLabel="Refuser" missing="Indiquez le motif du refus." warning="Le paiement ne partira pas. Ce qu’il payait redevient à payer."
        action={{ mutateAsync: (reason) => sign.mutateAsync({ id: p.id, accept: false, reason }), isPending: sign.isPending, error: sign.error }} onDone={close} />}
      {open === 'CANCEL' && <ReasonForm title={`Annuler ${p.payment_number}`} label="Motif" placeholder={p.status === 'PAID' ? 'ex. virement rejeté par la banque' : 'ex. mauvais compte'} submitLabel="Annuler ce paiement" missing="Indiquez le motif."
        warning={p.status !== 'PAID' ? 'Le paiement ne partira pas. Ce qu’il payait redevient à payer.' : p.method === 'CASH' ? 'Le caissier doit avoir remis l’argent dans son tiroir. Ce bon redevient à payer.' : 'À faire seulement si tout l’argent est revenu. Ce qu’il payait redevient à payer. Si l’argent d’une seule personne est revenu, ouvrez plutôt le détail.'}
        action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: p.id, reason }), isPending: cancel.isPending, error: cancel.error }} onDone={close} />}
      {open === 'COMPLETE' && <CompleteForm payment={p} onDone={close} />}
      {open === null && (
        <>
          {sign.isError && <ErrorText>{sign.error.message}</ErrorText>}
          <div className="flex flex-wrap gap-2">
            {p.can_sign && <Button variant="module" disabled={sign.isPending} aria-label={`Signer ${p.payment_number}`} onClick={() => void submit(null, () => sign.mutateAsync({ id: p.id, accept: true }))}>{sign.isPending ? 'Envoi…' : 'Signer'}</Button>}
            {p.can_sign && <Button variant="outline" disabled={sign.isPending} aria-label={`Refuser ${p.payment_number}`} onClick={() => { sign.reset(); setOpen('REFUSE') }}>Refuser…</Button>}
            {p.can_complete && <Button variant="module" aria-label={`Noter le départ de ${p.payment_number}`} onClick={() => setOpen('COMPLETE')}>Le paiement est parti…</Button>}
            {p.can_cancel && !p.can_sign && <Button variant="outline" aria-label={`Annuler ${p.payment_number}`} onClick={() => { cancel.reset(); setOpen('CANCEL') }}>Annuler…</Button>}
          </div>
        </>
      )}
    </li>
  )
}

const EMPTY: Record<Exclude<PaymentsView, 'DUE'>, string> = { TO_SIGN: 'Aucun paiement n’attend de signature.', TO_PAY: 'Aucun paiement prêt à partir.', PAID: 'Aucun paiement effectué pour l’instant.', ENDED: 'Aucun paiement refusé ou annulé.' }

/** Paiement des salaires, des avances, de la CNSS et des impôts. */
export function StaffPaymentsPage() {
  const { user } = useAuth()
  const signs = [useCan('treasury.sign'), useCan('treasury.sign_direction')].some(Boolean)
  const facilityId = user?.facilityId ?? ''
  // Un compteur du tableau de bord ouvre sa liste (`?filtre=`).
  const [params] = useSearchParams()
  const [view, setView] = useState<PaymentsView>(params.get('filtre') === 'TO_PAY' ? 'TO_PAY' : signs ? 'TO_SIGN' : 'DUE')
  const [prepared, setPrepared] = useState(false)
  const payments = useStaffPayments(facilityId)
  return (
    <HrPage title="paiements">
      <div className="space-y-4">
        <Hint>
          <p>Une fois la paie validée, le comptable prépare les paiements. Le directeur financier ou le directeur signe les virements, les chèques et le mobile money ; le caissier remet les espèces (moins de 100 000 FCFA).</p>
          <p>Un virement peut payer tout le monde d’un coup. La comptabilité reçoit seulement le total, jamais le salaire de chacun.</p>
        </Hint>
        <ViewSwitch label="Paiements à afficher" value={view} onChange={(v) => { setView(v); setPrepared(false) }}
          options={[{ value: 'DUE', label: 'À payer' }, { value: 'TO_SIGN', label: 'À signer' }, { value: 'TO_PAY', label: 'Prêts à partir' }, { value: 'PAID', label: 'Payés' }, { value: 'ENDED', label: 'Refusés, annulés' }]} />
        {view === 'DUE' ? <Dues facilityId={facilityId} onPrepared={() => setPrepared(true)} /> : (
          <Loaded query={payments}>
            {(all) => {
              const rows = all.filter((p) => inView(p, view))
              return rows.length === 0 ? <p className="text-slate-600">{EMPTY[view]}</p> : <ul aria-label="Paiements du personnel" className="max-w-4xl divide-y divide-slate-200">{rows.map((p) => <PaymentRow key={p.id} payment={p} />)}</ul>
            }}
          </Loaded>
        )}
        {prepared && view === 'DUE' && <p role="status" className="text-sm text-green-800">Paiement préparé. Il se suit dans « À signer » ou, pour des espèces, dans « Prêts à partir ».</p>}
      </div>
    </HrPage>
  )
}
