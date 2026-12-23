import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { CARE_LABELS, sameDose, SOURCE_LABELS } from '@/modules/hospitalization/components/careDisplay'
import { Notice, Section, StaleNotice, WriteError } from '@/modules/hospitalization/components/Parts'
import { useAnswerVerbal, useCares, useCloseCare, useVisitUnlinked } from '../hooks/useRecord'
import type { Care, VisitRecord } from '../types'
import { NoteOrderedForm, OrderForm, VerbalForm } from './CareForms'
import { canStillNote, careGroup, careText, isPresent, type CareGroup } from './recordDisplay'

type Action = 'note' | 'cancel' | 'error' | 'confirm' | 'dispute'

const ACTIONS: Record<Exclude<Action, 'note'>, { title: string; field: string; submit: string; done: string }> = {
  cancel: { title: 'Annuler la prescription', field: 'Motif', submit: 'Annuler ce soin', done: 'Prescription annulée' },
  error: { title: 'Signaler une erreur de saisie', field: 'Quelle est l’erreur ?', submit: 'Signaler comme erroné', done: 'Saisie signalée comme erronée' },
  confirm: { title: 'Confirmer l’ordre oral', field: 'Remarque (facultatif)', submit: 'Je confirme cet ordre', done: 'Ordre oral confirmé' },
  dispute: { title: 'Contester l’ordre oral', field: 'Pourquoi contestez-vous cet ordre ?', submit: 'Contester', done: 'Ordre oral contesté' },
}

/** Annuler, signaler une erreur, répondre à un ordre oral : un texte et un bouton. */
function ReasonForm({ care, action, onDone, onClose }: {
  care: Care; action: Exclude<Action, 'note'>; onDone: (message: string) => void; onClose: () => void
}) {
  const close = useCloseCare()
  const answer = useAnswerVerbal()
  const write = action === 'cancel' || action === 'error' ? close : answer
  const [version, setVersion] = useState(care.updated_at)
  const [text, setText] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const a = ACTIONS[action]
  return (
    <form noValidate aria-label={`${a.title} : ${care.label}`} className="mt-2 space-y-2" onSubmit={(e) => {
      e.preventDefault()
      if (write.isPending) return
      if (action !== 'confirm' && text.trim() === '') return setFormError('Indiquez le motif.')
      setFormError(null)
      const target = { id: care.id, updatedAt: version }
      const options = { onSuccess: () => onDone(`${a.done} : ${care.label}.`) }
      if (action === 'cancel' || action === 'error') close.mutate({ care: target, action, reason: text }, options)
      else answer.mutate({ care: target, confirmed: action === 'confirm', note: text }, options)
    }}>
      {action === 'error' && <p className="text-sm text-slate-700">Les produits déduits reviennent au stock. Un soin prescrit redevient « à faire ».</p>}
      <TextField label={a.field} maxLength={action === 'error' ? 300 : 500} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
      <WriteError message={formError} error={write.error} onResume={() => { setVersion(care.updated_at); write.reset() }} />
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={write.isPending}>{a.submit}</Button>
        <Button variant="outline" disabled={write.isPending} onClick={onClose}>Fermer</Button>
      </div>
    </form>
  )
}

function CareLine({ care: c, record, onDone, onHold }: {
  care: Care; record: VisitRecord; onDone: (message: string) => void
  /** Un formulaire s'ouvre ou se ferme sur cette ligne. */
  onHold: (open: boolean) => void
}) {
  const { user } = useAuth()
  const canTreat = useCan('emergency.treat')
  const canCare = useCan('emergency.care')
  const [action, setOpened] = useState<Action | null>(null)
  const setAction = (a: Action | null) => { setOpened(a); onHold(a !== null) }
  const group = careGroup(c)
  const noted = c.status === 'DONE' || c.status === 'NOT_DONE'
  const myOrder = c.verbal_status === 'PENDING' && noted && c.ordered_by === user?.userId
  const buttons = [
    group === 'todo' && canCare && canStillNote(record.visit) && { action: 'note' as const, label: 'Noter' },
    myOrder && { action: 'confirm' as const, label: 'Confirmer' },
    myOrder && { action: 'dispute' as const, label: 'Contester' },
    group === 'todo' && canTreat && { action: 'cancel' as const, label: 'Annuler' },
    noted && c.performed_by === user?.userId && { action: 'error' as const, label: 'Signaler une erreur' },
  ].filter((b) => b !== false)
  const finish = (message: string) => { setAction(null); onDone(message) }
  const given = [
    c.dose_given && (sameDose(c.dose_given, c.dose) ? `dose donnée : ${c.dose_given}` : `DOSE DONNÉE : ${c.dose_given}`),
    c.result && `résultat : ${c.result}`,
    c.products.length > 0 ? c.products.map((p) => `${p.name} × ${p.quantity}`).join(', ')
      : c.product_source && c.product_source !== 'PHARMACY' && SOURCE_LABELS[c.product_source],
  ].filter(Boolean).join(' · ')
  return (
    <li className="py-2 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-64 flex-1">
          <p className={group === 'closed' ? 'text-slate-500 line-through' : 'text-slate-900'}>
            <strong>{careText(c)}</strong> <span className="text-xs text-slate-600">{CARE_LABELS[c.care_type]}</span>
          </p>
          {c.instructions && <p className="text-slate-700">{c.instructions}</p>}
          <p className="text-xs text-slate-600">
            {c.verbal_status ? `Ordre oral de ${c.orderedByName ?? '—'}` : `Prescrit le ${formatDayTime(c.ordered_at)} par ${c.orderedByName ?? '—'}`}
          </p>
          {c.performed_at && (
            <p className={c.status === 'NOT_DONE' ? 'font-semibold text-amber-900' : 'text-slate-800'}>
              {c.status === 'NOT_DONE' ? 'Pas fait' : c.status === 'DONE' ? 'Fait' : 'Avait été noté'} le {formatDayTime(c.performed_at)} par {c.performedByName ?? '—'}
              {c.not_done_reason && ` : ${c.not_done_reason}`}
            </p>
          )}
          {given && <p className="text-slate-700">{given}</p>}
          {c.note && <p className="text-slate-700">Remarque : {c.note}</p>}
          {c.override_reason && <p className="font-medium text-amber-900">Écart expliqué : {c.override_reason}</p>}
          {c.verbal_status === 'PENDING' && noted && <p className="font-semibold text-amber-900">{c.orderedByName ?? 'Le médecin'} doit confirmer cet ordre.</p>}
          {c.verbal_status === 'CONFIRMED' && <p className="text-xs text-slate-600">Ordre confirmé{c.verbal_note && ` : ${c.verbal_note}`}</p>}
          {c.verbal_status === 'DISPUTED' && <p className="font-semibold text-red-800">Ordre contesté par le médecin : {c.verbal_note}</p>}
          {c.closed_reason && <p className="text-xs text-red-800">{c.status === 'CANCELLED' ? 'Annulé' : 'Signalé comme erroné'} : {c.closed_reason}</p>}
        </div>
        {!action && buttons.map((b) => (
          <Button key={b.action} variant={b.action === 'note' || b.action === 'confirm' ? 'module' : 'outline'} aria-label={`${b.label} : ${c.label}`}
            onClick={() => setAction(b.action)}>{b.label}</Button>
        ))}
      </div>
      {action === 'note' && <NoteOrderedForm care={c} record={record} onDone={finish} onClose={() => setAction(null)} />}
      {action && action !== 'note' && <ReasonForm care={c} action={action} onDone={finish} onClose={() => setAction(null)} />}
    </li>
  )
}

/** Soins du passage : à faire, ordres oraux à confirmer, faits, annulés. */
export function CaresSection({ record }: { record: VisitRecord }) {
  const { visit } = record
  const canTreat = useCan('emergency.treat')
  const canCare = useCan('emergency.care')
  const cares = useCares(visit.id)
  const unlinked = useVisitUnlinked(visit.id)
  const [writing, setWriting] = useState<'order' | 'verbal' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  // Ligne en cours de saisie : elle reste à sa place, même si un collègue la note entre-temps.
  const [held, setHeld] = useState<{ id: string; group: CareGroup } | null>(null)
  const groupOf = (c: Care) => (held?.id === c.id ? held.group : careGroup(c))
  const all = cares.data ?? []
  const groups = {
    todo: all.filter((c) => groupOf(c) === 'todo'), verbal: all.filter((c) => groupOf(c) === 'verbal'),
    done: all.filter((c) => groupOf(c) === 'done'), closed: all.filter((c) => groupOf(c) === 'closed'),
  }
  const done = (m: string) => { setWriting(null); setMessage(m) }
  const list = (rows: Care[]) => (
    <ul className="divide-y divide-slate-100">
      {rows.map((c) => (
        <CareLine key={c.id} care={c} record={record} onDone={setMessage} onHold={(open) => setHeld(open ? { id: c.id, group: careGroup(c) } : null)} />
      ))}
    </ul>
  )
  const open = (what: 'order' | 'verbal') => { setMessage(null); setWriting(what) }
  return (
    <>
      {writing === 'order' && <OrderForm record={record} waiting={groups.todo} onDone={done} onClose={() => setWriting(null)} />}
      {writing === 'verbal' && <VerbalForm record={record} onDone={done} onClose={() => setWriting(null)} />}
      <Section title="Soins" aside={!writing && (
        <div className="flex flex-wrap gap-2">
          {canTreat && isPresent(visit) && visit.status !== 'WAITING' && <Button variant="module" onClick={() => open('order')}>Prescrire un soin</Button>}
          {canCare && canStillNote(visit) && <Button variant="outline" onClick={() => open('verbal')}>Noter un ordre oral</Button>}
        </div>
      )}>
        <div role="status">{message && <Notice tone="info">{message}</Notice>}</div>
        <StaleNotice query={cares} />
        {unlinked.isError && <Notice tone="error">Produits notés dans la pharmacie illisibles : vérifiez avant de donner un médicament. {unlinked.error.message}</Notice>}
        {unlinked.data && unlinked.data.length > 0 && (
          <div className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-slate-900">
            <p className="font-semibold">Produits déjà donnés, notés seulement dans la pharmacie. Vérifiez avant de redonner :</p>
            <ul className="list-disc pl-5">
              {unlinked.data.map((u) => (
                <li key={u.administration_id}>{formatDayTime(u.administered_at)} : {u.product_name} × {u.quantity}, par {u.administered_by_name}{u.note && ` (${u.note})`}</li>
              ))}
            </ul>
          </div>
        )}
        {cares.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
          : !cares.data ? <Notice tone="error">{cares.error?.message}</Notice>
            : all.length === 0 ? <p className="text-sm text-slate-600">Aucun soin pour l’instant.</p> : (
              <div className="space-y-4">
                {groups.verbal.length > 0 && <div><h4 className="text-sm font-semibold text-amber-900">Ordres oraux à régler ({groups.verbal.length})</h4>{list(groups.verbal)}</div>}
                {groups.todo.length > 0 && <div><h4 className="text-sm font-semibold text-slate-800">À faire ({groups.todo.length})</h4>{list(groups.todo)}</div>}
                {groups.done.length > 0 && <div><h4 className="text-sm font-semibold text-slate-800">Notés ({groups.done.length})</h4>{list(groups.done)}</div>}
                {groups.closed.length > 0 && <details className="text-sm"><summary>Annulés ou erronés ({groups.closed.length})</summary>{list(groups.closed)}</details>}
              </div>
            )}
      </Section>
    </>
  )
}
