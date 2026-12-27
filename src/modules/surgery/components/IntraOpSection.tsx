import { useRef, useState } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { CorrectedDeathNotice } from '@/modules/hospitalization/components/DeathCorrection'
import { correctionMessage } from '@/modules/hospitalization/components/deathCorrectionRules'
import { useAbortSurgery, useCompleteSafetyCheck, useCorrectDeath, useRecordTime, useStartSurgery } from '../hooks/useSurgery'
import type { Destination, SafetyPhase, SurgeryDetail } from '../types'
import { Notice, Section, TextAreaField } from './Parts'
import {
  CHECKLIST, checklistAnswers, DESTINATION_LABELS, formatTime, localInputToIso, PHASES, TIME_EVENTS,
} from './surgeryDisplay'

/** Heure facultative saisie après coup (dossier papier) ; vide = maintenant. */
function LaterTime({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [open, setOpen] = useState(value !== '')
  return open ? (
    <div className="flex flex-wrap items-end gap-2">
      <TextField label={label} type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} />
      <Button variant="outline" onClick={() => { onChange(''); setOpen(false) }}>Utiliser l’heure actuelle</Button>
    </div>
  ) : (
    <button type="button" className="text-sm text-slate-700 underline" onClick={() => setOpen(true)}>
      Saisir une autre heure (après coup)
    </button>
  )
}

const at = (v: string) => (v === '' ? undefined : localInputToIso(v))

function destinationOptions(canDeclareDeath: boolean) {
  return (Object.keys(DESTINATION_LABELS) as Destination[])
    .filter((d) => d !== 'DECEASED' || canDeclareDeath)
    .map((d) => ({ value: d, label: DESTINATION_LABELS[d] }))
}

/** Entrée du patient en salle. */
export function StartPanel({ detail, canReadAssessments }: { detail: SurgeryDetail; canReadAssessments: boolean }) {
  const start = useStartSurgery(detail.surgery.id)
  const [time, setTime] = useState('')
  const inFlight = useRef(false)
  // Sans droit de lecture sur l'anesthésie, on laisse la base décider.
  const latest = detail.assessments[0]?.decision
  const blocked = canReadAssessments && latest !== 'FIT'
    && !(detail.surgery.urgency === 'EMERGENCY' && latest === undefined)
  if (blocked) {
    return (
      <Section title="Entrée en salle">
        <p className="text-sm text-slate-700">
          Le patient doit d’abord être déclaré apte par l’anesthésiste (consultation pré-anesthésique).
        </p>
      </Section>
    )
  }
  return (
    <Section title="Entrée en salle">
      <LaterTime label="Heure d’entrée en salle" value={time} onChange={setTime} />
      {start.error && <Notice tone="error">{start.error.message}</Notice>}
      <Button
        variant="module"
        disabled={start.isPending}
        onClick={() => {
          if (inFlight.current) return
          inFlight.current = true
          start.mutateAsync(at(time)).then(() => undefined, () => undefined).finally(() => { inFlight.current = false })
        }}
      >
        Le patient entre en salle
      </Button>
    </Section>
  )
}

function PhaseForm({ detail, phase }: { detail: SurgeryDetail; phase: SafetyPhase }) {
  const complete = useCompleteSafetyCheck(detail.surgery.id)
  const inFlight = useRef(false)
  const [answers, setAnswers] = useState<Record<string, 'YES' | 'NA' | ''>>({})
  const [notes, setNotes] = useState('')
  const [time, setTime] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const { items } = CHECKLIST[phase]

  function submit() {
    if (inFlight.current) return
    const payload = checklistAnswers(phase, answers)
    if (!payload) return setFormError('Tous les points doivent être vérifiés avant de valider ce temps.')
    setFormError(null)
    inFlight.current = true
    complete.mutateAsync({ phase, items: payload, notes, at: at(time) })
      .then(() => undefined, () => undefined).finally(() => { inFlight.current = false })
  }

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <fieldset disabled={complete.isPending} className="space-y-1.5">
        <legend className="sr-only">{CHECKLIST[phase].title}</legend>
        {items.map((item) => (
          <div key={item.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-sm px-2 py-1 odd:bg-slate-50">
            <span className="min-w-64 flex-1 text-sm text-slate-900">{item.label}</span>
            <label className="inline-flex items-center gap-1 text-sm">
              <input type="checkbox" aria-label={`${item.label} : vérifié`} checked={answers[item.key] === 'YES'}
                onChange={(e) => setAnswers((a) => ({ ...a, [item.key]: e.target.checked ? 'YES' : '' }))} />
              Vérifié
            </label>
            {item.allowsNa && (
              <label className="inline-flex items-center gap-1 text-sm">
                <input type="checkbox" aria-label={`${item.label} : sans objet`} checked={answers[item.key] === 'NA'}
                  onChange={(e) => setAnswers((a) => ({ ...a, [item.key]: e.target.checked ? 'NA' : '' }))} />
                Sans objet
              </label>
            )}
          </div>
        ))}
        <TextAreaField label="Remarques (facultatif)" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <LaterTime label="Heure de la vérification" value={time} onChange={setTime} />
      </fieldset>
      {(formError || complete.error) && <Notice tone="error">{formError ?? complete.error?.message}</Notice>}
      <Button type="submit" variant="module" disabled={complete.isPending}>Valider « {CHECKLIST[phase].title} »</Button>
    </form>
  )
}

/** Check-list de sécurité : trois temps, dans l'ordre. */
export function ChecklistPanel({ detail, canAct }: { detail: SurgeryDetail; canAct: boolean }) {
  const s = detail.surgery
  const next = PHASES.find((p) => !detail.checks.some((c) => c.phase === p))
  const nameOf = (userId: string) => detail.team.find((m) => m.user_id === userId)?.name ?? '—'
  return (
    <Section title="Check-list de sécurité (OMS)">
      <ol className="space-y-3">
        {PHASES.map((phase, i) => {
          const check = detail.checks.find((c) => c.phase === phase)
          return (
            <li key={phase} className="rounded-sm border border-slate-200 p-3">
              <p className="text-sm font-semibold text-slate-800">
                {i + 1}. {CHECKLIST[phase].title}
                {check && (
                  <span className="ml-2 font-normal text-emerald-800">
                    ✓ fait à {formatTime(check.completed_at)} par {nameOf(check.completed_by)}
                  </span>
                )}
              </p>
              {check?.notes && <p className="text-sm text-slate-700">Remarques : {check.notes}</p>}
              {!check && phase === next && canAct && s.status === 'IN_PROGRESS' && (
                phase === 'SIGN_OUT' && !s.closure_at
                  ? <p className="mt-1 text-sm text-slate-600">À remplir après la fermeture.</p>
                  : <div className="mt-2"><PhaseForm detail={detail} phase={phase} /></div>
              )}
            </li>
          )
        })}
      </ol>
    </Section>
  )
}

/** Heures clés, dans l'ordre ; la sortie de salle termine l'intervention. */
export function TimesPanel({ detail, canAct, canDeclareDeath }: { detail: SurgeryDetail; canAct: boolean; canDeclareDeath: boolean }) {
  const s = detail.surgery
  const record = useRecordTime(s.id)
  const inFlight = useRef(false)
  const [time, setTime] = useState('')
  const [destination, setDestination] = useState<Destination | ''>('')
  const [formError, setFormError] = useState<string | null>(null)
  const next = TIME_EVENTS.find((e) => !s[e.column])
  const done = (phase: SafetyPhase) => detail.checks.some((c) => c.phase === phase)
  // Ce qui manque avant la prochaine étape (la base le refuserait) : on l'explique au lieu du bouton.
  const missing = !next ? null
    : next.event === 'ANESTHESIA_START' && !done('SIGN_IN') ? 'Remplissez d’abord la check-list « Avant l’anesthésie ».'
    : next.event === 'INCISION' && !done('TIME_OUT') ? 'Remplissez d’abord la check-list « Avant l’incision ».'
    : next.event === 'PATIENT_OUT' && !done('SIGN_OUT') ? 'Remplissez d’abord la check-list « Avant la sortie de salle ».'
    : null

  function submit() {
    if (inFlight.current || !next) return
    if (next.event === 'PATIENT_OUT' && !destination) return setFormError('Indiquez où va le patient.')
    setFormError(null)
    inFlight.current = true
    record
      .mutateAsync({ event: next.event, at: at(time), destination: next.event === 'PATIENT_OUT' ? (destination as Destination) : undefined })
      .then(() => { setTime(''); setDestination('') }, () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <Section title="Heures clés">
      <dl className="grid gap-2 sm:grid-cols-5">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Entrée en salle</dt>
          <dd className="text-sm">{s.patient_in_room_at ? formatDayTime(s.patient_in_room_at) : '—'}</dd>
        </div>
        {TIME_EVENTS.map((e) => (
          <div key={e.event}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{e.label}</dt>
            <dd className="text-sm">{s[e.column] ? formatDayTime(s[e.column] as string) : '—'}</dd>
          </div>
        ))}
      </dl>
      {s.outcome_destination && (
        <p className="text-sm text-slate-800">
          Destination : <strong>{DESTINATION_LABELS[s.outcome_destination as Destination]}</strong>
          {s.aborted_reason && <> · intervention interrompue : {s.aborted_reason}</>}
        </p>
      )}
      {canAct && s.status === 'IN_PROGRESS' && next && missing && (
        <p className="border-t border-slate-200 pt-3 text-sm text-slate-700">Prochaine étape : {next.label.toLowerCase()}. {missing}</p>
      )}
      {canAct && s.status === 'IN_PROGRESS' && next && !missing && (
        <form key={next.event} className="space-y-2 border-t border-slate-200 pt-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <fieldset disabled={record.isPending} className="space-y-2">
            {next.event === 'PATIENT_OUT' && (
              <SelectField className="max-w-sm" label="Destination à la sortie de salle" value={destination}
                onChange={(e) => setDestination(e.target.value as Destination | '')} options={destinationOptions(canDeclareDeath)} />
            )}
            <LaterTime label={`Heure : ${next.label.toLowerCase()}`} value={time} onChange={setTime} />
          </fieldset>
          {(formError || record.error) && <Notice tone="error">{formError ?? record.error?.message}</Notice>}
          <Button type="submit" variant="module" disabled={record.isPending}>Noter : {next.label.toLowerCase()}</Button>
        </form>
      )}
    </Section>
  )
}

/** Intervention interrompue en salle (avant la fermeture). */
export function AbortPanel({ detail, canDeclareDeath }: { detail: SurgeryDetail; canDeclareDeath: boolean }) {
  const abort = useAbortSurgery(detail.surgery.id)
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [destination, setDestination] = useState<Destination | ''>('')
  const [time, setTime] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>Interrompre l’intervention…</Button>
    )
  }
  function submit() {
    if (inFlight.current) return
    if (reason.trim() === '') return setFormError('Indiquez le motif de l’interruption.')
    if (!destination) return setFormError('Indiquez où va le patient.')
    setFormError(null)
    inFlight.current = true
    abort.mutateAsync({ reason, destination: destination as Destination, at: at(time) })
      .then(() => setOpen(false), () => undefined).finally(() => { inFlight.current = false })
  }
  return (
    <Section title="Interrompre l’intervention">
      <p className="text-sm text-slate-700">
        Le patient sort de salle sans fermeture notée (incident, décision de l’équipe). Le compte rendu et la feuille
        d’anesthésie restent à signer.
      </p>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={abort.isPending} className="space-y-2">
          <TextField label="Motif de l’interruption" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          <SelectField className="max-w-sm" label="Destination à la sortie de salle" value={destination}
            onChange={(e) => setDestination(e.target.value as Destination | '')} options={destinationOptions(canDeclareDeath)} />
          <LaterTime label="Heure de sortie de salle" value={time} onChange={setTime} />
        </fieldset>
        {(formError || abort.error) && <Notice tone="error">{formError ?? abort.error?.message}</Notice>}
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={abort.isPending}>Confirmer l’interruption</Button>
          <Button variant="outline" onClick={() => setOpen(false)}>Retour</Button>
        </div>
      </form>
    </Section>
  )
}

/** Décès déclaré par erreur : correction par le chirurgien ou l'anesthésiste, et trace de la correction. */
export function DeathCorrectionPanel({ detail, canCorrect }: { detail: SurgeryDetail; canCorrect: boolean }) {
  const s = detail.surgery
  const correct = useCorrectDeath(s.id)
  const inFlight = useRef(false)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [destination, setDestination] = useState<Destination | ''>('')
  const [formError, setFormError] = useState<string | null>(null)
  if (s.death_corrected_at) {
    return (
      <>
        {correct.data && <Notice tone="info">{correctionMessage(correct.data)}</Notice>}
        <CorrectedDeathNotice row={s} name={detail.deathCorrectedByName} />
      </>
    )
  }
  if (s.outcome_destination !== 'DECEASED' || !canCorrect) return null
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>Corriger un décès déclaré par erreur…</Button>
  function submit() {
    if (inFlight.current) return
    if (reason.trim() === '') return setFormError('Indiquez le motif de la correction.')
    if (!destination) return setFormError('Indiquez où est allé le patient.')
    setFormError(null)
    inFlight.current = true
    correct.mutateAsync({ reason, destination }).then(() => setOpen(false), () => undefined).finally(() => { inFlight.current = false })
  }
  return (
    <Section title="Corriger un décès déclaré par erreur">
      <p className="text-sm text-slate-700">
        Le dossier du patient redevient actif. Votre nom, l’heure et le motif restent notés sur l’intervention.
        Un compte rendu déjà signé se complète par un avenant.
      </p>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <fieldset disabled={correct.isPending} className="space-y-2">
          <TextField label="Motif de la correction" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          <SelectField className="max-w-sm" label="Vraie destination à la sortie de salle" value={destination}
            onChange={(e) => setDestination(e.target.value as Destination | '')} options={destinationOptions(false)} />
        </fieldset>
        {(formError || correct.error) && <Notice tone="error">{formError ?? correct.error?.message}</Notice>}
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={correct.isPending}>Confirmer la correction</Button>
          <Button variant="outline" onClick={() => setOpen(false)}>Retour</Button>
        </div>
      </form>
    </Section>
  )
}
