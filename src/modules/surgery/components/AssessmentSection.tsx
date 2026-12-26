import { useRef, useState } from 'react'
import { formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { PatientAllergiesLine } from '@/modules/patients/components/PatientAllergiesLine'
import { useRecordAssessment } from '../hooks/useSurgery'
import type { Assessment, SurgeryDetail } from '../types'
import { Field, Notice, Section, TextAreaField } from './Parts'
import { DECISION_LABELS } from './surgeryDisplay'

const EMPTY = {
  asa: '', mallampati: '', fasting: '', decision: '', allergies: '', history: '', treatments: '', airway: '', notes: '',
}

function AssessmentView({ a, latest }: { a: Assessment; latest: boolean }) {
  return (
    <div className={`rounded-sm border p-3 ${latest ? 'border-(--mod)' : 'border-slate-200 opacity-80'}`}>
      <p className="mb-2 text-sm text-slate-700">
        {latest ? 'Consultation en vigueur' : 'Consultation précédente'} · {formatDayTime(a.assessed_at)} · {a.anesthetist_name ?? '—'}
      </p>
      <dl className="grid gap-2 sm:grid-cols-4">
        <Field label="Décision" value={<strong>{DECISION_LABELS[a.decision] ?? a.decision}</strong>} />
        <Field label="ASA" value={a.asa_class} />
        <Field label="Mallampati" value={a.mallampati} />
        <Field label="À jeun" value={a.fasting_confirmed ? 'Oui' : 'Non'} />
        <Field label="Allergies" value={a.allergies} />
        <Field label="Antécédents" value={a.medical_history} />
        <Field label="Traitements en cours" value={a.current_treatments} />
        <Field label="Voies aériennes" value={a.airway_notes} />
      </dl>
      {a.decision_notes && <p className="mt-2 text-sm text-slate-800">Commentaire : {a.decision_notes}</p>}
    </div>
  )
}

/** Consultation pré-anesthésique : historique (la plus récente compte) et nouvelle saisie. */
export function AssessmentSection({ detail, canAssess }: { detail: SurgeryDetail; canAssess: boolean }) {
  const s = detail.surgery
  const record = useRecordAssessment(s.id)
  const inFlight = useRef(false)
  const [v, setV] = useState(EMPTY)
  const [formError, setFormError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const open = canAssess && (s.status === 'REQUESTED' || s.status === 'SCHEDULED')
  const set = (patch: Partial<typeof EMPTY>) => { setV((x) => ({ ...x, ...patch })); setDone(false) }

  function submit() {
    if (inFlight.current) return
    if (!v.asa) return setFormError('Indiquez la classe ASA.')
    if (!v.fasting) return setFormError('Indiquez si le jeûne est respecté.')
    if (!v.decision) return setFormError('Indiquez la décision.')
    if (v.decision !== 'FIT' && v.notes.trim() === '') return setFormError('Expliquez pourquoi le patient n’est pas apte.')
    setFormError(null)
    inFlight.current = true
    record
      .mutateAsync({
        asaClass: Number(v.asa),
        mallampati: v.mallampati ? Number(v.mallampati) : null,
        fastingConfirmed: v.fasting === 'yes',
        decision: v.decision as 'FIT' | 'UNFIT' | 'DEFERRED',
        allergies: v.allergies,
        medicalHistory: v.history,
        currentTreatments: v.treatments,
        airwayNotes: v.airway,
        decisionNotes: v.notes,
      })
      .then(() => { setV(EMPTY); setDone(true) }, () => undefined)
      .finally(() => { inFlight.current = false })
  }

  return (
    <Section title="Consultation pré-anesthésique">
      {detail.assessments.length === 0 ? (
        <p className="text-sm text-slate-600">
          Aucune consultation pré-anesthésique.{' '}
          {s.urgency === 'EMERGENCY' ? 'Urgence vitale : le patient peut entrer en salle sans elle.' : 'Elle est obligatoire avant l’entrée en salle.'}
        </p>
      ) : (
        <div className="space-y-2">
          {detail.assessments.map((a, i) => <AssessmentView key={a.id} a={a} latest={i === 0} />)}
        </div>
      )}
      {done && <Notice tone="info">Consultation pré-anesthésique enregistrée.</Notice>}
      {open && (
        <form className="space-y-3 border-t border-slate-200 pt-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
          <p className="text-sm font-semibold text-slate-800">
            {detail.assessments.length === 0 ? 'Nouvelle consultation' : 'Nouvelle consultation (remplace la précédente)'}
          </p>
          <p className="text-xs text-slate-600">Signée à votre nom à l’enregistrement ; elle ne pourra plus être modifiée.</p>
          <PatientAllergiesLine patientId={s.patient_id} document={s.surgery_number} />
          <fieldset disabled={record.isPending} className="grid gap-3 md:grid-cols-4">
            <SelectField label="Classe ASA" value={v.asa} onChange={(e) => set({ asa: e.target.value })}
              options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `ASA ${n}` }))} />
            <SelectField label="Mallampati" value={v.mallampati} placeholder="— non évalué —" onChange={(e) => set({ mallampati: e.target.value })}
              options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `Classe ${n}` }))} />
            <SelectField label="À jeun" value={v.fasting} onChange={(e) => set({ fasting: e.target.value })}
              options={[{ value: 'yes', label: 'Oui' }, { value: 'no', label: 'Non' }]} />
            <SelectField label="Décision" value={v.decision} onChange={(e) => set({ decision: e.target.value })}
              options={Object.entries(DECISION_LABELS).map(([value, label]) => ({ value, label }))} />
            <TextAreaField className="md:col-span-2" label="Allergies" rows={2} maxLength={500} value={v.allergies}
              onChange={(e) => set({ allergies: e.target.value })} />
            <TextAreaField className="md:col-span-2" label="Antécédents" rows={2} maxLength={2000} value={v.history}
              onChange={(e) => set({ history: e.target.value })} />
            <TextAreaField className="md:col-span-2" label="Traitements en cours" rows={2} maxLength={1000} value={v.treatments}
              onChange={(e) => set({ treatments: e.target.value })} />
            <TextAreaField className="md:col-span-2" label="Voies aériennes" rows={2} maxLength={1000} value={v.airway}
              onChange={(e) => set({ airway: e.target.value })} />
            <TextAreaField className="md:col-span-4" label="Commentaire de la décision (obligatoire si pas apte)" rows={2}
              maxLength={1000} value={v.notes} onChange={(e) => set({ notes: e.target.value })} />
          </fieldset>
          {(formError || record.error) && <Notice tone="error">{formError ?? record.error?.message}</Notice>}
          <Button type="submit" variant="module" disabled={record.isPending}>Enregistrer et signer la consultation</Button>
        </form>
      )}
    </Section>
  )
}
