import { useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { CARE_LABELS, SOURCE_LABELS } from '@/modules/hospitalization/components/careDisplay'
import { Notice, StaleNotice, WriteError } from '@/modules/hospitalization/components/Parts'
import { useMarkSessionError, usePatientCares, useStopCare } from '../hooks/useCareSheet'
import type { CareSession, SheetCare } from '../types'
import { careText, doneCount, dueText, isOpen, lastDone, nextDue, rhythmText } from './careSheetDisplay'
import { NoteSessionForm } from './NoteSessionForm'

/** Arrêter un soin, ou signaler une séance notée par erreur : un motif, puis l'envoi. */
function ReasonForm({ label, submitLabel, pending, error, onSubmit, onClose }: {
  label: string
  submitLabel: string
  pending: boolean
  error: Error | null
  onSubmit: (reason: string) => void
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [missing, setMissing] = useState(false)
  return (
    <form noValidate className="mt-2 w-full space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3"
      onSubmit={(e) => { e.preventDefault(); if (reason.trim() === '') setMissing(true); else onSubmit(reason) }}>
      <TextField label={label} maxLength={300} value={reason} autoFocus onChange={(e) => { setReason(e.target.value); setMissing(false) }} />
      <WriteError message={missing ? 'Indiquez le motif.' : null} error={error} onResume={onClose} />
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={pending}>{submitLabel}</Button>
        <Button variant="outline" disabled={pending} onClick={onClose}>Retour</Button>
      </div>
    </form>
  )
}

function SessionLine({ session: s, onDone }: { session: CareSession; onDone: (message: string) => void }) {
  const { user } = useAuth()
  const canCare = useCan('consultation.care')
  const mark = useMarkSessionError()
  const [open, setOpen] = useState(false)
  const wrong = s.status === 'ENTERED_IN_ERROR'
  return (
    <li className="py-1 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className={wrong ? 'text-slate-500 line-through' : 'text-slate-900'}>
          {formatDayTime(s.performed_at)} : {s.outcome === 'DONE' ? 'fait' : `pas fait (${s.not_done_reason})`}, par {s.performerName ?? '—'}
          {s.dose_given && ` · ${s.dose_given}`}
          {s.result && ` · ${s.result}`}
          {s.product_source && s.product_source !== 'PHARMACY' && ` · ${SOURCE_LABELS[s.product_source]}`}
          {s.note && ` · ${s.note}`}
        </span>
        {!wrong && canCare && s.performed_by === user?.userId && !open && (
          <button type="button" className="min-h-6 text-xs text-slate-700 underline" onClick={() => setOpen(true)}>Signaler une erreur de saisie</button>
        )}
      </div>
      {s.override_reason && !wrong && <p className="font-medium text-amber-900">Écart expliqué : {s.override_reason}</p>}
      {wrong && <p className="text-xs text-red-800">Signalé comme erroné : {s.error_reason}</p>}
      {open && !wrong && (
        <ReasonForm label="Pourquoi cette saisie est erronée" submitLabel="Confirmer : saisie erronée" pending={mark.isPending} error={mark.error}
          onSubmit={(reason) => mark.mutateAsync({ session: s, reason }).then(() => { setOpen(false); onDone('Saisie signalée comme erronée : la séance reste à faire.') }, () => undefined)}
          onClose={() => { mark.reset(); setOpen(false) }} />
      )}
    </li>
  )
}

/** Demande à la pharmacie des articles d'un soin (cathéter, gants, seringues…), puis retour ici. */
function suppliesPath(c: SheetCare, here: string): string {
  const p = new URLSearchParams({ patient: c.patient_id, soin: c.id, soinLibelle: careText(c), retour: here })
  return `/pharmacie/demandes/nouvelle?${p.toString()}`
}

function CareLine({ care: c, patientName, onDone, onHold }: {
  care: SheetCare
  patientName: string
  onDone: (message: string) => void
  /** Une saisie est ouverte sur cette ligne : elle ne doit pas changer de place. */
  onHold: (open: boolean) => void
}) {
  const canCare = useCan('consultation.care')
  const canStop = useCan('consultation.sign')
  const canRequest = useCan('pharmacy.request')
  const location = useLocation()
  const stop = useStopCare()
  const [action, setShown] = useState<'note' | 'stop' | null>(null)
  const setAction = (next: 'note' | 'stop' | null) => { setShown(next); onHold(next !== null) }
  const count = doneCount(c)
  const open = isOpen(c)
  const finish = (m: string) => { setAction(null); onDone(m) }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-slate-900">
            <span className="mr-2 text-xs font-semibold text-(--mod)">{CARE_LABELS[c.care_type]}</span>
            <strong>{careText(c)}</strong> <span className="text-slate-700">· {rhythmText(c)}</span>
          </p>
          <p className="text-xs text-slate-600">
            Prescrit le {formatDayTime(c.activated_at as string)} par {c.orderedByName ?? '—'} · {count} sur {c.sessions_planned} fait{count > 1 ? 's' : ''}
          </p>
          {open && <p className="text-sm font-medium text-slate-900">Prochaine séance : {dueText(nextDue(c, lastDone(c)), c.interval_hours, formatDayTime)}</p>}
          {c.instructions && <p className="text-sm text-slate-700">Consignes : {c.instructions}</p>}
          {c.status === 'STOPPED' && (
            <p className="text-sm font-medium text-amber-900">Arrêté le {formatDayTime(c.stopped_at as string)} par {c.stoppedByName ?? '—'} : {c.stop_reason}</p>
          )}
        </div>
        {!action && (
          <>
            {canCare && <Button variant={open ? 'module' : 'outline'} aria-label={`Noter une séance : ${c.label}`} onClick={() => setAction('note')}>
              {open ? 'Noter le soin' : 'Noter un oubli'}
            </Button>}
            {canRequest && (canCare || canStop) && c.status === 'ACTIVE' && (
              <Link to={suppliesPath(c, `${location.pathname}${location.search}`)} aria-label={`Articles pour ce soin : ${c.label}`}
                className="inline-flex min-h-10 items-center rounded-sm border border-slate-300 px-3 text-sm text-slate-800 hover:bg-slate-50">
                Articles pour ce soin
              </Link>
            )}
            {canStop && open && <Button variant="outline" aria-label={`Arrêter : ${c.label}`} onClick={() => setAction('stop')}>Arrêter</Button>}
          </>
        )}
      </div>
      {c.sessions.length > 0 && (
        <ul className="mt-1 border-l-2 border-slate-200 pl-3">
          {c.sessions.map((s) => <SessionLine key={s.id} session={s} onDone={onDone} />)}
        </ul>
      )}
      {action === 'note' && (
        <NoteSessionForm care={c} patientId={c.patient_id} patientName={patientName} facilityId={c.facility_id} stopped={c.status === 'STOPPED'}
          onDone={finish} onClose={() => setAction(null)} />
      )}
      {action === 'stop' && (
        <ReasonForm label="Pourquoi arrêter ce soin" submitLabel="Arrêter le soin" pending={stop.isPending} error={stop.error}
          onSubmit={(reason) => stop.mutateAsync({ care: c, reason }).then(() => finish(`Soin arrêté : ${c.label}.`), () => undefined)}
          onClose={() => { stop.reset(); setAction(null) }} />
      )}
    </li>
  )
}

/**
 * Feuille de soins d'un patient : soins prescrits en consultation, à faire puis terminés, avec chaque séance.
 * Visible avec consultation.view ; l'infirmier y note, le médecin y arrête un soin.
 */
export function PatientCareSheet({ patientId, patientName }: { patientId: string; patientName: string }) {
  const canView = useCan('consultation.view')
  const cares = usePatientCares(patientId, canView)
  const [message, setMessage] = useState<string | null>(null)
  // Lignes en cours de saisie, avec leur liste du départ : une relecture ne referme pas le formulaire.
  const [held, setHeld] = useState<Record<string, boolean | undefined>>({})
  const status = useRef<HTMLDivElement>(null)
  if (!canView) return null
  const all = cares.data ?? []
  const inTodo = (c: SheetCare) => held[c.id] ?? isOpen(c)
  const todo = all.filter(inTodo)
  const closed = all.filter((c) => !inTodo(c))
  const say = (m: string) => { setMessage(m); status.current?.focus() }
  const list = (rows: SheetCare[]) => (
    <ul className="divide-y divide-slate-100">
      {rows.map((c) => <CareLine key={c.id} care={c} patientName={patientName} onDone={say}
        onHold={(open) => setHeld((h) => ({ ...h, [c.id]: open ? isOpen(c) : undefined }))} />)}
    </ul>
  )
  return (
    <section aria-labelledby="care-sheet-title" className="space-y-3 rounded-sm border border-slate-200 p-4">
      <h3 id="care-sheet-title" className="text-base font-semibold text-slate-800">Feuille de soins</h3>
      <div ref={status} tabIndex={-1} role="status" className="outline-none">{message && <Notice tone="info">{message}</Notice>}</div>
      <StaleNotice query={cares} />
      {cares.isPending ? <p className="text-sm text-slate-600">Chargement…</p>
        : !cares.data ? <Notice tone="error">{cares.error?.message}</Notice>
          : all.length === 0 ? <p className="text-sm text-slate-600">Aucun soin prescrit en consultation.</p> : (
            <>
              {todo.length > 0 && <div><h4 className="text-sm font-semibold text-slate-800">À faire ({todo.length})</h4>{list(todo)}</div>}
              {closed.length > 0 && <div><h4 className="text-sm font-semibold text-slate-800">Terminés ou arrêtés ({closed.length})</h4>{list(closed)}</div>}
            </>
          )}
    </section>
  )
}
