import { useState, type FormEvent, type ReactNode } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { formatDate, formatTimestampDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useDiagnoses, useMedications } from '@/modules/consultations/hooks/useConsultations'
import { useMedicalChange, useMedicalSummary, type MedicalChange } from '../hooks/useMedicalSummary'
import {
  ALLERGY_CATEGORIES, ALLERGY_SEVERITIES, HISTORY_CATEGORIES, MENTION_SOURCES,
  type MedicalKind, type MedicalSummary, type MedicalTopic,
} from '../medicalTypes'
import { usefulMentions } from './medicalDisplay'

const FREE_TEXT = 'free'
const labelOf = (options: { value: string; label: string }[], value: string | null) => options.find((o) => o.value === value)?.label

interface TopicText {
  topic: MedicalTopic
  kind: MedicalKind
  title: string
  add: string
  noneButton: string
  noneSaid: string
  /** Fin normale d'une ligne (l'autre fin possible : saisie par erreur). */
  end: { status: string; button: string }
}
const TOPICS: Record<MedicalTopic, TopicText> = {
  ALLERGIES: {
    topic: 'ALLERGIES', kind: 'ALLERGY', title: 'Allergies', add: 'Ajouter une allergie',
    noneButton: 'Aucune allergie connue', noneSaid: 'Aucune allergie connue', end: { status: 'INACTIVE', button: 'Allergie écartée' },
  },
  HISTORY: {
    topic: 'HISTORY', kind: 'HISTORY', title: 'Antécédents', add: 'Ajouter un antécédent',
    noneButton: 'Aucun antécédent connu', noneSaid: 'Aucun antécédent connu', end: { status: 'RESOLVED', button: 'Guéri ou terminé' },
  },
  TREATMENTS: {
    topic: 'TREATMENTS', kind: 'TREATMENT', title: 'Traitements au long cours', add: 'Ajouter un traitement',
    noneButton: 'Aucun traitement en cours', noneSaid: 'Aucun traitement en cours', end: { status: 'STOPPED', button: 'Traitement arrêté' },
  },
}

interface Line { id: string; main: string; detail: string; closed: string | null; recorded: string; tone?: 'danger' }

function linesOf(topic: MedicalTopic, data: MedicalSummary): Line[] {
  const by = (row: { recorded_at: string; recorder: { display_name: string } | null }) =>
    `noté le ${formatTimestampDate(row.recorded_at)}${row.recorder ? ` par ${row.recorder.display_name}` : ''}`
  const closed = (row: { status: string; closed_at: string | null; close_reason: string | null }, word: string) =>
    row.status === 'ACTIVE' ? null : `${word} le ${formatTimestampDate(row.closed_at)} : ${row.close_reason}`
  if (topic === 'ALLERGIES') {
    return data.allergies.map((a) => ({
      id: a.id, main: a.substance, tone: 'danger',
      detail: [labelOf(ALLERGY_CATEGORIES, a.category)?.split(' (')[0], a.reaction, a.severity && `allergie ${labelOf(ALLERGY_SEVERITIES, a.severity)?.toLowerCase()}`].filter(Boolean).join(' · '),
      closed: closed(a, 'écartée'), recorded: by(a),
    }))
  }
  if (topic === 'HISTORY') {
    return data.history.map((h) => ({
      id: h.id, main: h.diagnosis ? `${h.label} (${h.diagnosis.code})` : h.label,
      detail: [labelOf(HISTORY_CATEGORIES, h.category)?.split(' (')[0], h.onset_year && `${h.category === 'SURGICAL' ? 'en' : 'depuis'} ${h.onset_year}`, h.notes].filter(Boolean).join(' · '),
      closed: closed(h, 'terminé'), recorded: by(h),
    }))
  }
  return data.treatments.map((t) => ({
    id: t.id, main: t.medication?.name ?? t.free_text ?? '',
    detail: [t.posology, t.reason && `pour : ${t.reason}`, t.started_on && `depuis le ${formatDate(t.started_on)}`].filter(Boolean).join(' · '),
    closed: closed(t, 'arrêté'), recorded: by(t),
  }))
}

function noneSince(topic: MedicalTopic, data: MedicalSummary): string | null {
  if (!data.none) return null
  if (topic === 'ALLERGIES') return data.none.no_known_allergies_at
  return topic === 'HISTORY' ? data.none.no_known_history_at : data.none.no_current_treatments_at
}

interface FormProps { busy: boolean; submit: (change: MedicalChange) => void; cancel: () => void; initial: string }

function FormFrame({ busy, onSubmit, cancel, children }: { busy: boolean; onSubmit: () => void; cancel: () => void; children: ReactNode }) {
  function handle(e: FormEvent) {
    e.preventDefault()
    onSubmit()
  }
  return (
    <form onSubmit={handle} className="mt-3 rounded-sm border border-slate-200 bg-slate-50 p-3">
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        {children}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" variant="module">{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
          <Button variant="outline" onClick={cancel}>Annuler</Button>
        </div>
      </fieldset>
    </form>
  )
}

function AllergyForm({ busy, submit, cancel, initial }: FormProps) {
  const [v, setV] = useState({ substance: initial, category: '', reaction: '', severity: '' })
  return (
    <FormFrame busy={busy} cancel={cancel} onSubmit={() => submit({ type: 'allergy', values: v })}>
      <TextField label="Allergie à" required maxLength={200} autoFocus value={v.substance} onChange={(e) => setV({ ...v, substance: e.target.value })} placeholder="ex. Pénicilline" />
      <SelectField label="Type" required placeholder="— choisir —" options={ALLERGY_CATEGORIES} value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} />
      <TextField label="Réaction (facultatif)" maxLength={300} value={v.reaction} onChange={(e) => setV({ ...v, reaction: e.target.value })} placeholder="ex. urticaire, gonflement" />
      <SelectField label="Gravité (facultatif)" placeholder="Non précisée" options={ALLERGY_SEVERITIES} value={v.severity} onChange={(e) => setV({ ...v, severity: e.target.value })} />
      <p className="text-xs text-slate-600 sm:col-span-2">Une seule allergie par ligne.</p>
    </FormFrame>
  )
}

function HistoryForm({ busy, submit, cancel, initial }: FormProps) {
  const { data: diagnoses = [], isError } = useDiagnoses()
  const [v, setV] = useState({ category: '', diagnosisId: initial ? FREE_TEXT : '', label: initial, onsetYear: '', notes: '' })
  const free = v.diagnosisId === FREE_TEXT || isError
  return (
    <FormFrame busy={busy} cancel={cancel} onSubmit={() => submit({ type: 'history', values: { ...v, diagnosisId: free ? '' : v.diagnosisId, label: free ? v.label : '' } })}>
      <SelectField label="Type" required autoFocus placeholder="— choisir —" options={HISTORY_CATEGORIES} value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} />
      <SelectField label="Antécédent" required={!isError} placeholder="— choisir —" value={v.diagnosisId} onChange={(e) => setV({ ...v, diagnosisId: e.target.value })}
        options={[{ value: FREE_TEXT, label: 'Autre : à écrire' }, ...diagnoses.map((d) => ({ value: d.id, label: `${d.name} (${d.code})` }))]} />
      {free && <TextField label="Antécédent en toutes lettres" required maxLength={300} className="sm:col-span-2" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="ex. appendicectomie ; diabète de la mère" />}
      <TextField label="Année (facultatif)" type="number" min={1900} max={Number(todayIso().slice(0, 4))} value={v.onsetYear} onChange={(e) => setV({ ...v, onsetYear: e.target.value })} />
      <TextField label="Précisions (facultatif)" maxLength={1000} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />
    </FormFrame>
  )
}

function TreatmentForm({ busy, submit, cancel, initial }: FormProps) {
  const { data: medications = [], isError } = useMedications()
  const [v, setV] = useState({ medicationId: initial ? FREE_TEXT : '', freeText: initial, posology: '', reason: '', startedOn: '' })
  const free = v.medicationId === FREE_TEXT || isError
  return (
    <FormFrame busy={busy} cancel={cancel} onSubmit={() => submit({ type: 'treatment', values: { ...v, medicationId: free ? '' : v.medicationId, freeText: free ? v.freeText : '' } })}>
      <SelectField label="Médicament" required={!isError} autoFocus placeholder="— choisir —" value={v.medicationId} onChange={(e) => setV({ ...v, medicationId: e.target.value })}
        options={[{ value: FREE_TEXT, label: 'Autre : à écrire' }, ...medications.map((m) => ({ value: m.id, label: m.name }))]} />
      {free && <TextField label="Traitement en toutes lettres" required maxLength={200} value={v.freeText} onChange={(e) => setV({ ...v, freeText: e.target.value })} />}
      <TextField label="Posologie (facultatif)" maxLength={300} value={v.posology} onChange={(e) => setV({ ...v, posology: e.target.value })} placeholder="ex. 1 comprimé le matin" />
      <TextField label="Pour quelle maladie (facultatif)" maxLength={200} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
      <TextField label="Depuis le (facultatif)" type="date" max={todayIso()} value={v.startedOn} onChange={(e) => setV({ ...v, startedOn: e.target.value })} />
    </FormFrame>
  )
}

const FORMS = { ALLERGIES: AllergyForm, HISTORY: HistoryForm, TREATMENTS: TreatmentForm }

function CloseForm({ text, busy, submit, cancel }: { text: TopicText; busy: boolean; submit: (status: string, reason: string) => void; cancel: () => void }) {
  const [status, setStatus] = useState(text.end.status)
  const [reason, setReason] = useState('')
  return (
    <FormFrame busy={busy} cancel={cancel} onSubmit={() => submit(status, reason)}>
      <SelectField label="Que s’est-il passé ?" placeholder={null} value={status} onChange={(e) => setStatus(e.target.value)}
        options={[{ value: text.end.status, label: text.end.button }, { value: 'ENTERED_IN_ERROR', label: 'Saisi par erreur (retirer du dossier)' }]} />
      <TextField label="Motif" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
    </FormFrame>
  )
}

function TopicSection({ topic, patientId, data }: { topic: MedicalTopic; patientId: string; data: MedicalSummary }) {
  const text = TOPICS[topic]
  const canEdit = useCan('patient.edit_medical')
  const change = useMedicalChange(patientId)
  /** null : rien d'ouvert ; sinon le texte de départ du formulaire (repris d'un autre document, ou vide). */
  const [adding, setAdding] = useState<string | null>(null)
  const [closing, setClosing] = useState<string | null>(null)
  const lines = linesOf(topic, data)
  const active = lines.filter((l) => !l.closed)
  const past = lines.filter((l) => l.closed)
  const since = noneSince(topic, data)
  const mentions = usefulMentions(data, topic)
  const Form = FORMS[topic]
  const run = (c: MedicalChange) => change.mutate(c, { onSuccess: () => { setAdding(null); setClosing(null) } })
  // Un antécédent guéri reste un antécédent : la mention « aucun » n'a plus de sens.
  const canSayNone = topic === 'HISTORY' ? lines.length === 0 : active.length === 0
  const titleId = `medical-${topic.toLowerCase()}`

  return (
    <section aria-labelledby={titleId} className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={titleId} className="text-base font-semibold text-slate-800">{text.title}</h3>
        {canEdit && adding === null && (
          <button type="button" className="ml-auto text-sm text-(--mod) underline" onClick={() => { change.reset(); setClosing(null); setAdding('') }}>{text.add}</button>
        )}
      </div>

      {active.length === 0 && (since ? (
        <p className="mt-2 text-sm text-slate-700">{text.noneSaid} (noté le {formatTimestampDate(since)}).</p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <p className={topic === 'ALLERGIES' ? 'font-semibold text-amber-900' : 'text-slate-600'}>
            {past.length > 0 ? (topic === 'ALLERGIES' ? 'Aucune allergie active ; reposez la question au patient.' : 'Rien en cours.') : 'Non renseigné : la question n’a pas encore été posée.'}
          </p>
          {canEdit && canSayNone && (
            <Button variant="outline" disabled={change.isPending} onClick={() => run({ type: 'none', topic, none: true })}>{text.noneButton}</Button>
          )}
        </div>
      ))}

      {active.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {active.map((l) => (
            <li key={l.id} className="py-1.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className={`font-semibold ${l.tone === 'danger' ? 'text-red-800' : 'text-slate-900'}`}>{l.main}</span>
                <span className="text-slate-700">{l.detail}</span>
                {canEdit && closing !== l.id && (
                  <button type="button" aria-label={`Changer : ${l.main}`} className="ml-auto text-(--mod) underline"
                    onClick={() => { change.reset(); setAdding(null); setClosing(l.id) }}>
                    Changer
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500">{l.recorded}</p>
              {closing === l.id && (
                <CloseForm text={text} busy={change.isPending} cancel={() => setClosing(null)}
                  submit={(status, reason) => run({ type: 'close', kind: text.kind, id: l.id, status, reason })} />
              )}
            </li>
          ))}
        </ul>
      )}

      {adding !== null && <Form key={adding} initial={adding} busy={change.isPending} cancel={() => setAdding(null)} submit={run} />}
      {change.isError && <p role="alert" className="mt-2 text-sm text-red-800">{change.error.message}</p>}

      {mentions.length > 0 && (
        <div className="mt-3 rounded-sm border border-amber-300 bg-amber-50 p-2 text-sm text-amber-950">
          <p className="font-semibold">Écrit ailleurs dans le dossier, à vérifier avec le patient :</p>
          <ul className="mt-1 space-y-1">
            {mentions.map((m) => (
              <li key={`${m.document_number}-${m.content}`}>
                « {m.content} » — {MENTION_SOURCES[m.source]}, {m.document_number}, le {formatTimestampDate(m.noted_at)}
                {canEdit && (
                  <button type="button" className="ml-2 underline" onClick={() => { change.reset(); setClosing(null); setAdding(m.content.slice(0, 200)) }}>Reporter</button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {past.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-slate-600">{topic === 'HISTORY' ? 'Antécédents guéris ou terminés' : 'Anciennes lignes'} ({past.length})</summary>
          <ul className="mt-1 space-y-1 text-slate-700">
            {past.map((l) => <li key={l.id}><span className="font-medium">{l.main}</span>{l.detail && ` · ${l.detail}`} — {l.closed}</li>)}
          </ul>
        </details>
      )}
    </section>
  )
}

/** Résumé médical : allergies, antécédents, traitements au long cours. */
export function MedicalSummarySections({ patientId }: { patientId: string }) {
  const canView = useCan('patient.view_medical')
  const { data, isPending, isError, error } = useMedicalSummary(patientId, canView)
  if (!canView) return null
  if (isPending) return <p className="text-slate-600">Chargement…</p>
  if (isError) return <p role="alert" className="text-red-800">{error.message}</p>
  return (
    <>
      <TopicSection topic="ALLERGIES" patientId={patientId} data={data} />
      <TopicSection topic="HISTORY" patientId={patientId} data={data} />
      <TopicSection topic="TREATMENTS" patientId={patientId} data={data} />
    </>
  )
}
