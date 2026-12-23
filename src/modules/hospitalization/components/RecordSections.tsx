import { useRef, useState, type ReactNode } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useMarkError, useRecordNote, useRecordVisit, useRequestId, useSetAllergies } from '../hooks/useStayRecord'
import type { Admission, NursingNote, Visit } from '../types'
import { canStillWrite, optionalTime } from './hospitalizationDisplay'
import { Notice, Section, TextAreaField, WriteError } from './Parts'

/** Allergies : toujours en haut du dossier, et l'absence de réponse se voit autant qu'une allergie. */
export function Allergies({ admission: a }: { admission: Admission }) {
  const canCare = useCan('hospitalization.care')
  const canVisit = useCan('hospitalization.visit')
  const save = useSetAllergies()
  const [open, setOpen] = useState(false)
  const [version, setVersion] = useState('')
  const [text, setText] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const writable = (canCare || canVisit) && a.status !== 'CANCELLED' && a.status !== 'DISCHARGED'
  function submit() {
    if (save.isPending) return
    if (text.trim() === '') return setFormError('Écrivez les allergies, ou « aucune connue ».')
    setFormError(null)
    save.mutate({ admission: { id: a.id, updatedAt: version }, allergies: text }, { onSuccess: () => setOpen(false) })
  }
  return (
    <div className={`rounded-sm border p-3 text-sm ${a.allergies ? 'border-slate-300 bg-white' : 'border-amber-300 bg-amber-50'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-800">Allergies :</span>
        <span className="font-semibold text-slate-900">{a.allergies ?? 'pas encore demandées au patient'}</span>
        {writable && !open && (
          <button type="button" className="ml-auto underline" onClick={() => {
            save.reset(); setText(a.allergies ?? ''); setVersion(a.updated_at); setFormError(null); setOpen(true)
          }}>
            {a.allergies ? 'Modifier les allergies' : 'Noter les allergies'}
          </button>
        )}
      </div>
      {open && writable && (
        <form noValidate aria-label="Allergies" className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <TextField label="Allergies connues" maxLength={500} autoFocus placeholder="ex. pénicilline (éruption), ou « aucune connue »"
            value={text} onChange={(e) => setText(e.target.value)} />
          {version !== a.updated_at && !save.isPending && (
            <p className="text-slate-700">Texte enregistré en ce moment : {a.allergies ?? 'rien'}.</p>
          )}
          <WriteError message={formError} error={save.error} onResume={() => { setVersion(a.updated_at); save.reset() }} />
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={save.isPending}>Enregistrer</Button>
            <Button variant="outline" onClick={() => setText('Aucune connue')}>Aucune connue</Button>
            <Button variant="outline" onClick={() => setOpen(false)}>Fermer</Button>
          </div>
        </form>
      )}
    </div>
  )
}

/** L'auteur signale sa saisie comme erronée ; elle reste au dossier, barrée. */
function MarkError({ kind, entry }: { kind: 'VISIT' | 'NOTE'; entry: { id: string; updated_at: string } }) {
  const mark = useMarkError()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  if (!open) {
    return <button type="button" className="text-xs text-red-800 underline" onClick={() => setOpen(true)}>Saisie erronée…</button>
  }
  return (
    <form noValidate aria-label="Signaler la saisie erronée" className="mt-1 space-y-2" onSubmit={(e) => {
      e.preventDefault()
      if (mark.isPending) return
      if (reason.trim() === '') return setFormError('Indiquez pourquoi la saisie est erronée.')
      setFormError(null)
      mark.mutate({ kind, entry: { id: entry.id, updatedAt: entry.updated_at }, reason })
    }}>
      <TextField label="Motif de l’erreur" maxLength={300} autoFocus placeholder="ex. mauvais patient" value={reason} onChange={(e) => setReason(e.target.value)} />
      <WriteError message={formError} error={mark.error} onResume={() => mark.reset()} />
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={mark.isPending}>Signaler comme erronée</Button>
        <Button variant="outline" onClick={() => setOpen(false)}>Fermer</Button>
      </div>
    </form>
  )
}

const FIRST = 5

/** Les plus récentes d'abord ; le reste à la demande, sans cacher qu'il contient du « important ». */
function Entries<T extends { id: string }>({ rows, empty, isImportant, children }: {
  rows: T[]
  empty: string
  isImportant?: (row: T) => boolean
  children: (row: T) => ReactNode
}) {
  const [all, setAll] = useState(false)
  if (rows.length === 0) return <p className="text-sm text-slate-600">{empty}</p>
  const hidden = all ? [] : rows.slice(FIRST)
  const important = isImportant ? hidden.filter(isImportant).length : 0
  return (
    <>
      <ul className="divide-y divide-slate-100 text-sm">
        {(all ? rows : rows.slice(0, FIRST)).map((r) => <li key={r.id} className="space-y-1 py-2">{children(r)}</li>)}
      </ul>
      {hidden.length > 0 && (
        <button type="button" className="text-sm underline" onClick={() => setAll(true)}>
          Voir les {hidden.length} plus anciennes{important > 0 && ` (dont ${important} importante${important > 1 ? 's' : ''})`}
        </button>
      )}
    </>
  )
}

function Entry({ kind, row, userId, head, children }: {
  kind: 'VISIT' | 'NOTE'
  row: Visit | NursingNote
  userId: string
  head: ReactNode
  children: ReactNode
}) {
  const wrong = row.status === 'ENTERED_IN_ERROR'
  const author = 'doctor_id' in row ? row.doctor_id : row.author_id
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">{head}<span>par {row.authorName ?? '—'}</span></p>
      <div className={`whitespace-pre-wrap break-words ${wrong ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{children}</div>
      {wrong && <p className="text-xs text-red-800">Saisie signalée comme erronée : {row.error_reason}</p>}
      {!wrong && author === userId && <MarkError kind={kind} entry={row} />}
    </>
  )
}

interface SectionProps<T> {
  admission: Admission
  rows: T[]
  /** Départ ou décès : la saisie est tardive, son heure doit être écrite. */
  ended: boolean
}

function VisitForm({ admission, ended, onDone }: { admission: Admission; ended: boolean; onDone: () => void }) {
  const record = useRecordVisit()
  const request = useRequestId(record)
  const inFlight = useRef(false)
  const [observations, setObservations] = useState('')
  const [plan, setPlan] = useState('')
  const [at, setAt] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  function submit() {
    if (inFlight.current) return
    if (observations.trim() === '') return setFormError('Écrivez vos observations.')
    if (ended && at === '') return setFormError('Indiquez l’heure de la visite.')
    setFormError(null)
    inFlight.current = true
    record.mutateAsync({ admissionId: admission.id, observations, plan, at: optionalTime(at), requestId: request.id })
      .then(onDone, () => undefined).finally(() => { inFlight.current = false })
  }
  return (
    <form noValidate aria-label="Nouvelle visite" className="space-y-3" onChange={request.onEdit} onSubmit={(e) => { e.preventDefault(); submit() }}>
      <TextAreaField label="Observations" rows={5} maxLength={5000} autoFocus disabled={record.isPending} value={observations} onChange={(e) => setObservations(e.target.value)} />
      <TextAreaField label="Conduite à tenir (facultatif)" rows={2} maxLength={2000} disabled={record.isPending} value={plan} onChange={(e) => setPlan(e.target.value)} />
      <TextField label={ended ? 'Heure de la visite' : 'Heure de la visite (vide = maintenant)'} type="datetime-local" className="max-w-xs"
        disabled={record.isPending} value={at} onChange={(e) => setAt(e.target.value)} />
      <WriteError message={formError} error={record.error} onResume={() => record.reset()} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={record.isPending}>Enregistrer la visite</Button>
        <Button variant="outline" disabled={record.isPending} onClick={onDone}>Fermer</Button>
      </div>
    </form>
  )
}

export function VisitsSection({ admission, rows, ended }: SectionProps<Visit>) {
  const { user } = useAuth()
  const canVisit = useCan('hospitalization.visit')
  const [open, setOpen] = useState(false)
  const writable = canVisit && canStillWrite(admission)
  return (
    <Section title="Visites du médecin" aside={writable && !open && <Button variant="outline" onClick={() => setOpen(true)}>Noter une visite</Button>}>
      {open && writable && <VisitForm admission={admission} ended={ended} onDone={() => setOpen(false)} />}
      <Entries rows={rows} empty="Aucune visite notée.">
        {(v) => (
          <Entry kind="VISIT" row={v} userId={user?.userId ?? ''} head={<strong>{formatDayTime(v.visited_at)}</strong>}>
            {v.observations}
            {v.plan && <p className="mt-1"><span className="font-semibold">Conduite à tenir :</span> {v.plan}</p>}
          </Entry>
        )}
      </Entries>
    </Section>
  )
}

const TOPICS = ['Douleur', 'Température', 'Alimentation', 'Pansement', 'Perfusion', 'Mobilité', 'Sommeil', 'Famille']

function NoteForm({ admission, onDone }: { admission: Admission; onDone: () => void }) {
  const record = useRecordNote()
  const request = useRequestId(record)
  const inFlight = useRef(false)
  const [content, setContent] = useState('')
  const [topic, setTopic] = useState('')
  const [important, setImportant] = useState(false)
  const [at, setAt] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  function submit() {
    if (inFlight.current) return
    if (content.trim() === '') return setFormError('Écrivez la transmission.')
    setFormError(null)
    inFlight.current = true
    record.mutateAsync({ admissionId: admission.id, content, topic, important, at: optionalTime(at), requestId: request.id })
      .then(onDone, () => undefined).finally(() => { inFlight.current = false })
  }
  return (
    <form noValidate aria-label="Nouvelle transmission" className="space-y-3" onChange={request.onEdit} onSubmit={(e) => { e.preventDefault(); submit() }}>
      <TextAreaField label="Transmission" rows={4} maxLength={3000} autoFocus disabled={record.isPending} value={content} onChange={(e) => setContent(e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Sujet (facultatif)" maxLength={100} list="nursing-topics" disabled={record.isPending} value={topic} onChange={(e) => setTopic(e.target.value)} />
        <datalist id="nursing-topics">{TOPICS.map((t) => <option key={t} value={t} />)}</datalist>
        <TextField label="Heure (vide = maintenant)" type="datetime-local" disabled={record.isPending} value={at} onChange={(e) => setAt(e.target.value)} />
      </div>
      <label className="flex min-h-9 items-center gap-2 text-sm text-slate-800">
        <input type="checkbox" checked={important} disabled={record.isPending} onChange={(e) => setImportant(e.target.checked)} />
        Important : à signaler à l’équipe suivante
      </label>
      <WriteError message={formError} error={record.error} onResume={() => record.reset()} />
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={record.isPending}>Enregistrer la transmission</Button>
        <Button variant="outline" disabled={record.isPending} onClick={onDone}>Fermer</Button>
      </div>
    </form>
  )
}

export function NotesSection({ admission, rows }: Omit<SectionProps<NursingNote>, 'ended'>) {
  const { user } = useAuth()
  const canCare = useCan('hospitalization.care')
  const [open, setOpen] = useState(false)
  const writable = canCare && canStillWrite(admission)
  return (
    <Section title="Transmissions" aside={writable && !open && <Button variant="outline" onClick={() => setOpen(true)}>Écrire une transmission</Button>}>
      {open && writable && <NoteForm admission={admission} onDone={() => setOpen(false)} />}
      <Entries rows={rows} empty="Aucune transmission." isImportant={(n) => n.is_important && n.status === 'RECORDED'}>
        {(n) => (
          <Entry kind="NOTE" row={n} userId={user?.userId ?? ''} head={(
            <>
              <strong>{formatDayTime(n.noted_at)}</strong>
              {n.is_important && <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">Important</span>}
              {n.topic && <span className="font-semibold text-slate-800">{n.topic}</span>}
            </>
          )}>
            {n.content}
          </Entry>
        )}
      </Entries>
    </Section>
  )
}

export function RecordUnavailable({ message }: { message: string }) {
  return <Notice tone="error">Visites, transmissions et sortie illisibles pour l’instant. {message}</Notice>
}
