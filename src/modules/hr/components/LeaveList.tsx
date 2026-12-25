import { useRef, useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useCancelLeave, useChangeLeaveEnd, useDecideLeave, useRecordProof } from '../hooks/useLeave'
import type { Leave } from '../types'
import { awaitsProof, canExtend, datesText, daysText, durationInDays, LEAVE_STATUS_TONES, statusText } from './leaveDisplay'
import { FORM, Reveal } from './Parts'
import { useSubmit } from './useSubmit'

/** Formulaire ouvert sur une demande : il garde la version lue à l'ouverture. */
interface FormProps { leave: Leave; onDone: (done?: string) => void }

function RefuseForm({ leave: l, onDone }: FormProps) {
  const decide = useDecideLeave()
  const sent = useRef(false)
  return <ReasonForm title="Refuser la demande" label="Pourquoi" placeholder="ex. trop d’absents cette semaine-là" submitLabel="Refuser" missing="Indiquez pourquoi vous refusez." warning={`${l.employee_name}, ${datesText(l.start_date, l.end_date)}. La personne lira votre motif.`}
    onDone={() => onDone(sent.current ? 'Demande refusée.' : undefined)} action={{ mutateAsync: async (note) => { await decide.mutateAsync({ id: l.id, accept: false, note, updatedAt: l.updated_at, confirmBalance: false }); sent.current = true }, isPending: decide.isPending, error: decide.error }} />
}

function CancelForm({ leave: l, onDone }: FormProps) {
  const cancel = useCancelLeave()
  const sent = useRef(false)
  if (l.status !== 'APPROVED') {
    return (
      <div role="group" aria-label="Retirer la demande" className={FORM}>
        <p>Retirer cette demande ? Vous pourrez en faire une autre.</p>
        {cancel.isError && <ErrorText>{cancel.error.message}</ErrorText>}
        <div className="flex gap-2">
          <Button variant="module" disabled={cancel.isPending} onClick={() => cancel.mutate({ id: l.id, reason: '', updatedAt: l.updated_at }, { onSuccess: () => onDone('Demande retirée.') })}>{cancel.isPending ? 'Envoi…' : 'Retirer'}</Button>
          <Button variant="outline" disabled={cancel.isPending} onClick={() => onDone()}>Revenir</Button>
        </div>
      </div>
    )
  }
  return <ReasonForm title="Annuler l’absence" label="Pourquoi" placeholder="ex. congé reporté" submitLabel="Annuler l’absence" missing="Indiquez pourquoi vous annulez cette absence." warning={`${l.employee_name}, ${datesText(l.start_date, l.end_date)}. Ses horaires de ces jours-là reviennent au planning.`}
    onDone={() => onDone(sent.current ? 'Absence annulée.' : undefined)} action={{ mutateAsync: async (reason) => { await cancel.mutateAsync({ id: l.id, reason, updatedAt: l.updated_at }); sent.current = true }, isPending: cancel.isPending, error: cancel.error }} />
}

function EndForm({ leave: l, onDone }: FormProps) {
  const [end, setEnd] = useState('')
  const [reason, setReason] = useState('')
  const change = useChangeLeaveEnd()
  const { error, submit } = useSubmit()
  const message = error ?? change.error?.message
  const longer = canExtend(l)
  return (
    <form noValidate aria-label="Changer la fin" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      const problem = !end || end < l.start_date || end === l.end_date ? 'Choisissez le nouveau dernier jour d’absence.' : end > l.end_date && !longer ? 'Ce congé ne se prolonge pas : notez une nouvelle demande pour les jours en plus.' : !reason.trim() ? 'Indiquez pourquoi.' : null
      void submit(problem, async () => {
        await change.mutateAsync({ id: l.id, end, reason, updatedAt: l.updated_at })
        onDone(end < l.end_date ? 'Absence écourtée.' : 'Absence prolongée.')
      })
    }}>
      <p className="text-sm">L’absence de {l.employee_name} est prévue {datesText(l.start_date, l.end_date)}. {longer ? 'Elle peut finir plus tôt ou plus tard' : 'Elle peut finir plus tôt'} : le planning suivra.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nouveau dernier jour d’absence" type="date" min={l.start_date} max={longer ? undefined : l.end_date} value={end} onChange={(e) => { setEnd(e.target.value); change.reset() }} />
        <TextField label="Pourquoi (jamais de motif médical)" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={change.isPending}>{change.isPending ? 'Envoi…' : 'Changer la fin'}</Button>
        <Button variant="outline" disabled={change.isPending} onClick={() => onDone()}>Revenir</Button>
      </div>
    </form>
  )
}

function ProofForm({ leave: l, onDone }: FormProps) {
  const [date, setDate] = useState(l.proof_received_on ?? todayIso())
  const proof = useRecordProof()
  const { error, submit } = useSubmit()
  const message = error ?? proof.error?.message
  return (
    <form noValidate aria-label="Justificatif" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(!date ? 'Indiquez le jour où vous l’avez reçu.' : null, async () => {
        await proof.mutateAsync({ id: l.id, date })
        onDone('Justificatif noté.')
      })
    }}>
      <TextField label={`Justificatif de ${l.employee_name}, reçu le`} type="date" className="max-w-xs" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={proof.isPending}>{proof.isPending ? 'Envoi…' : 'Enregistrer'}</Button>
        {l.proof_received_on && <Button variant="outline" disabled={proof.isPending} onClick={() => proof.mutate({ id: l.id, date: null }, { onSuccess: () => onDone('Justificatif de nouveau attendu.') })}>Noté par erreur</Button>}
        <Button variant="outline" disabled={proof.isPending} onClick={() => onDone()}>Revenir</Button>
      </div>
    </form>
  )
}

const FORMS = { REFUSE: RefuseForm, CANCEL: CancelForm, END: EndForm, PROOF: ProofForm }
type Kind = keyof typeof FORMS

/** Solde encore à confirmer : la base a répondu que le solde ne suffit pas. */
interface Problem { id: string; message: string; confirm: boolean }

function LeaveCard({ leave: l, busy, problem, onAccept, onOpen }: { leave: Leave; busy: boolean; problem: Problem | null; onAccept: (confirmBalance: boolean) => void; onOpen: (kind: Kind) => void }) {
  const canManage = useCan('hr.manage')
  const pending = l.status === 'REQUESTED' || l.status === 'MANAGER_OK'
  const withProof = canManage && !l.is_mine && l.needs_proof && (pending || l.status === 'APPROVED')
  return (
    <li className="max-w-4xl space-y-1.5 rounded-sm border border-slate-300 p-3 text-sm">
      <p className="flex flex-wrap items-baseline gap-x-3">
        {!l.is_mine && <strong className="font-semibold">{l.employee_name}</strong>}<span className={l.is_mine ? 'font-semibold' : ''}>{l.type_name}</span>
        <span>{datesText(l.start_date, l.end_date)}, {durationInDays(l.days, l.day_unit)}</span>
        <span className="ml-auto"><Badge tone={LEAVE_STATUS_TONES[l.status]}>{statusText(l)}</Badge></span>
      </p>
      {l.note && <p>Remarque : {l.note}</p>}
      {pending && l.category === 'ANNUAL' && <p className={l.balance === null || l.balance < l.days ? 'text-amber-900' : ''}>{l.balance === null ? 'Solde pas encore relevé par les ressources humaines.' : `Reste à prendre à cette date : ${daysText(l.balance)}, congés déjà acceptés compris.`}</p>}
      {l.status === 'REQUESTED' && l.is_final && !l.is_mine && !l.manager_is_me && <p className="text-slate-600">{l.manager_name ? `Le responsable, ${l.manager_name}, n’a pas encore répondu.` : 'Cette personne n’a pas de responsable direct.'}</p>}
      {l.manager_by_name && pending && <p className="text-slate-600">{l.created_by_name === l.manager_by_name ? 'Notée par' : 'Accord de'} {l.manager_by_name}.</p>}
      {l.decided_by_name && !pending && <p className="text-slate-600">{l.status === 'REFUSED' ? 'Refusé' : 'Décidé'} par {l.decided_by_name}{l.decision_note && ` : ${l.decision_note}`}</p>}
      {l.cancel_reason && <p className="text-slate-600">Annulé : {l.cancel_reason}</p>}
      {l.proof_received_on && <p className="text-slate-600">Justificatif reçu le {formatDate(l.proof_received_on)}.</p>}
      {awaitsProof(l) && <p className="text-amber-900">Justificatif à remettre aux ressources humaines.</p>}
      {l.worked_days > 0 && !l.is_mine && <p className="text-amber-900">Cette personne a pointé {l.worked_days} jour{l.worked_days > 1 ? 's' : ''} pendant son absence : changez la fin de l’absence, ou corrigez le pointage.</p>}
      {problem && <ErrorText>{problem.message}</ErrorText>}
      <div className="flex flex-wrap gap-2">
        {l.can_answer && <Button variant="module" disabled={busy} onClick={() => onAccept(problem?.confirm ?? false)}>{problem?.confirm ? 'Accepter quand même' : l.is_final ? 'Accepter' : 'Donner mon accord'}</Button>}
        {l.can_answer && <Button variant="outline" disabled={busy} onClick={() => onOpen('REFUSE')}>Refuser</Button>}
        {withProof && <Button variant="outline" disabled={busy} onClick={() => onOpen('PROOF')}>{l.proof_received_on ? 'Corriger le justificatif' : 'Justificatif reçu'}</Button>}
        {l.status === 'APPROVED' && l.is_final && (l.end_date > l.start_date || canExtend(l)) && <Button variant="outline" disabled={busy} onClick={() => onOpen('END')}>Changer la fin</Button>}
        {l.can_cancel && !(l.can_answer && !l.is_mine) && <Button variant="outline" disabled={busy} onClick={() => onOpen('CANCEL')}>{l.status === 'APPROVED' ? 'Annuler' : 'Retirer la demande'}</Button>}
      </div>
    </li>
  )
}

/** Demandes et absences. Le résultat d'une action reste affiché ici, même quand la demande quitte la liste. */
export function LeaveList({ label, leaves, empty }: { label: string; leaves: Leave[]; empty: string }) {
  const [open, setOpen] = useState<{ kind: Kind; leave: Leave } | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const decide = useDecideLeave()
  function accept(l: Leave, confirmBalance: boolean) {
    setDone(null)
    setProblem(null)
    setOpen(null)
    decide.mutate({ id: l.id, accept: true, note: '', updatedAt: l.updated_at, confirmBalance }, {
      onSuccess: () => setDone(`${l.employee_name} : ${l.is_final ? 'absence acceptée' : 'votre accord est noté, les ressources humaines décident'}.`),
      onError: (e) => setProblem({ id: l.id, message: e.message, confirm: e instanceof ServiceError && e.hint === 'CONFIRM_BALANCE' }),
    })
  }
  const Form = open && FORMS[open.kind]
  const elsewhere = problem && !leaves.some((l) => l.id === problem.id)
  return (
    <div className="space-y-2">
      {done && <p role="status" className="text-sm text-green-800">{done}</p>}
      {elsewhere && <ErrorText>{problem.message}</ErrorText>}
      {open && Form && <Reveal on={open}><Form key={open.leave.id + open.kind} leave={open.leave} onDone={(text) => { setOpen(null); setDone(text ?? null) }} /></Reveal>}
      {leaves.length === 0 ? <p className="text-slate-600">{empty}</p> : (
        <ul aria-label={label} className="space-y-2">
          {leaves.map((l) => <LeaveCard key={l.id} leave={l} busy={decide.isPending} problem={problem?.id === l.id ? problem : null} onAccept={(confirm) => accept(l, confirm)} onOpen={(kind) => { setDone(null); setProblem(null); setOpen({ kind, leave: l }) }} />)}
        </ul>
      )}
    </div>
  )
}
