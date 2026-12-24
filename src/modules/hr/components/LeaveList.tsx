import { useState } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { Badge, ErrorText } from '@/modules/purchasing/components/Parts'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useCancelLeave, useDecideLeave, useRecordProof, useShortenLeave } from '../hooks/useLeave'
import type { Leave } from '../types'
import { awaitsProof, datesText, daysText, durationInDays, LEAVE_STATUS_LABELS, LEAVE_STATUS_TONES } from './leaveDisplay'
import { FORM } from './Parts'
import { useSubmit } from './useSubmit'

function ShortenForm({ leave, onDone }: { leave: Leave; onDone: () => void }) {
  const [l] = useState(leave)
  const [end, setEnd] = useState('')
  const [reason, setReason] = useState('')
  const shorten = useShortenLeave()
  const { error, submit } = useSubmit()
  const message = error ?? shorten.error?.message
  return (
    <form noValidate aria-label="Écourter le congé" className={FORM} onSubmit={(e) => {
      e.preventDefault()
      void submit(!end || end < l.start_date || end >= l.end_date ? 'Choisissez un dernier jour plus tôt que prévu.' : !reason.trim() ? 'Indiquez pourquoi.' : null, async () => {
        await shorten.mutateAsync({ id: l.id, end, reason, updatedAt: l.updated_at })
        onDone()
      })
    }}>
      <p className="text-sm">{l.employee_name} devait être absent(e) {datesText(l.start_date, l.end_date)}. Les jours rendus reviennent au planning et au solde.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Nouveau dernier jour d’absence" type="date" min={l.start_date} max={l.end_date} value={end} onChange={(e) => setEnd(e.target.value)} />
        <TextField label="Pourquoi" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={shorten.isPending}>{shorten.isPending ? 'Envoi…' : 'Écourter'}</Button>
        <Button variant="outline" disabled={shorten.isPending} onClick={onDone}>Revenir</Button>
      </div>
    </form>
  )
}

type Open = 'REFUSE' | 'CANCEL' | 'SHORTEN' | null

function LeaveCard({ leave: l }: { leave: Leave }) {
  const canManage = useCan('hr.manage')
  const [open, setOpen] = useState<Open>(null)
  const decide = useDecideLeave()
  const cancel = useCancelLeave()
  const proof = useRecordProof()
  const pending = l.status === 'REQUESTED' || l.status === 'MANAGER_OK'
  const lowBalance = decide.error instanceof ServiceError && decide.error.hint === 'CONFIRM_BALANCE'
  const accept = (confirmBalance: boolean) => decide.mutate({ id: l.id, accept: true, note: '', updatedAt: l.updated_at, confirmBalance })
  const busy = decide.isPending || proof.isPending || cancel.isPending
  return (
    <li className="max-w-4xl space-y-1.5 rounded-sm border border-slate-300 p-3 text-sm">
      <p className="flex flex-wrap items-baseline gap-x-3">
        {!l.is_mine && <strong className="font-semibold">{l.employee_name}</strong>}<span className={l.is_mine ? 'font-semibold' : ''}>{l.type_name}</span>
        <span>{datesText(l.start_date, l.end_date)}, {durationInDays(l.days, l.day_unit)}</span>
        <span className="ml-auto"><Badge tone={LEAVE_STATUS_TONES[l.status]}>{LEAVE_STATUS_LABELS[l.status]}</Badge></span>
      </p>
      {l.note && <p>Remarque : {l.note}</p>}
      {pending && l.category === 'ANNUAL' && <p className={l.balance === null || l.balance < l.days ? 'text-amber-900' : ''}>{l.balance === null ? 'Solde pas encore relevé par les ressources humaines.' : `Solde à cette date : ${daysText(l.balance)}.`}</p>}
      {l.status === 'REQUESTED' && l.is_final && !l.is_mine && !l.manager_is_me && <p className="text-slate-600">{l.manager_name ? `Le responsable, ${l.manager_name}, n’a pas encore répondu.` : 'Cette personne n’a pas de responsable direct.'}</p>}
      {l.manager_by_name && pending && <p className="text-slate-600">Accord de {l.manager_by_name}.</p>}
      {l.decided_by_name && !pending && <p className="text-slate-600">{l.status === 'REFUSED' ? 'Refusé' : 'Décidé'} par {l.decided_by_name}{l.decision_note && ` : ${l.decision_note}`}</p>}
      {l.cancel_reason && <p className="text-slate-600">Annulé : {l.cancel_reason}</p>}
      {l.proof_received_on && <p className="text-slate-600">Justificatif reçu le {formatDate(l.proof_received_on)}.</p>}
      {awaitsProof(l) && <p className="text-amber-900">Justificatif à remettre aux ressources humaines.</p>}
      {(decide.error ?? proof.error) && <ErrorText>{(decide.error ?? proof.error)?.message}</ErrorText>}
      {open === null && (
        <div className="flex flex-wrap gap-2">
          {l.can_answer && !lowBalance && <Button variant="module" disabled={busy} onClick={() => accept(false)}>{decide.isPending ? 'Envoi…' : l.is_final ? 'Accepter' : 'Donner mon accord'}</Button>}
          {l.can_answer && lowBalance && <Button variant="module" disabled={busy} onClick={() => accept(true)}>{decide.isPending ? 'Envoi…' : 'Accepter quand même'}</Button>}
          {l.can_answer && <Button variant="outline" disabled={busy} onClick={() => setOpen('REFUSE')}>Refuser</Button>}
          {canManage && !l.is_mine && awaitsProof(l) && <Button variant="outline" disabled={busy} onClick={() => proof.mutate({ id: l.id, date: todayIso() })}>Justificatif reçu</Button>}
          {l.status === 'APPROVED' && l.is_final && l.end_date > l.start_date && <Button variant="outline" disabled={busy} onClick={() => setOpen('SHORTEN')}>Écourter</Button>}
          {((l.status === 'APPROVED' && l.is_final) || (pending && l.is_mine)) && <Button variant="outline" disabled={busy} onClick={() => setOpen('CANCEL')}>{l.is_mine ? 'Retirer ma demande' : 'Annuler'}</Button>}
        </div>
      )}
      {open === 'REFUSE' && <ReasonForm title="Refuser la demande" label="Pourquoi" placeholder="ex. trop d’absents cette semaine-là" submitLabel="Refuser" missing="Indiquez pourquoi vous refusez." warning="La personne lira votre motif." onDone={() => setOpen(null)}
        action={{ mutateAsync: (note) => decide.mutateAsync({ id: l.id, accept: false, note, updatedAt: l.updated_at, confirmBalance: false }), isPending: decide.isPending, error: null }} />}
      {open === 'CANCEL' && l.is_mine && (
        <div role="group" aria-label="Retirer ma demande" className={FORM}>
          <p>Retirer cette demande ? Vous pourrez en faire une autre.</p>
          {cancel.isError && <ErrorText>{cancel.error.message}</ErrorText>}
          <div className="flex gap-2">
            <Button variant="module" disabled={busy} onClick={() => cancel.mutate({ id: l.id, reason: '', updatedAt: l.updated_at }, { onSuccess: () => setOpen(null) })}>{cancel.isPending ? 'Envoi…' : 'Retirer'}</Button>
            <Button variant="outline" disabled={busy} onClick={() => setOpen(null)}>Revenir</Button>
          </div>
        </div>
      )}
      {open === 'CANCEL' && !l.is_mine && <ReasonForm title="Annuler le congé" label="Pourquoi" placeholder="ex. congé reporté" submitLabel="Annuler le congé" missing="Indiquez pourquoi vous annulez ce congé." warning="Les jours reviennent au planning et au solde." onDone={() => setOpen(null)}
        action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: l.id, reason, updatedAt: l.updated_at }), isPending: cancel.isPending, error: cancel.error }} />}
      {open === 'SHORTEN' && <ShortenForm leave={l} onDone={() => setOpen(null)} />}
    </li>
  )
}

export function LeaveList({ label, leaves, empty }: { label: string; leaves: Leave[]; empty: string }) {
  if (leaves.length === 0) return <p className="text-slate-600">{empty}</p>
  return <ul aria-label={label} className="space-y-2">{leaves.map((l) => <LeaveCard key={l.id} leave={l} />)}</ul>
}
