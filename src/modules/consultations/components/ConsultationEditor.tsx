import { useId, type ReactNode } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { useDiagnoses, useMedications } from '../hooks/useConsultations'
import { CaresFields } from './CaresFields'
import { medicationName } from './consultationForm'
import {
  EMPTY_DIAGNOSIS, EMPTY_ITEM, FREE_TEXT,
  type ConsultationFormValues, type Diagnosis, type DiagnosisInput, type ItemInput, type Medication,
} from '../types'

const FIELD = 'w-full rounded-sm border border-slate-300 bg-[color-mix(in_oklab,var(--mod)_6%,white)] px-3 py-2 text-slate-900 outline-none transition focus:border-(--mod) focus:bg-white focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)]'

function TextArea({ label, value, onChange, rows = 3, maxLength }:
  { label: string; value: string; onChange: (v: string) => void; rows?: number; maxLength: number }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>
      <textarea id={id} rows={rows} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-sm border border-slate-200 p-4">
      <legend className="px-1 text-base font-semibold text-slate-800">{title}</legend>
      {children}
    </fieldset>
  )
}

const diagnosisOptions = (list: Diagnosis[]) => [
  ...list.map((d) => ({ value: d.id, label: `${d.code} — ${d.name}` })),
  { value: FREE_TEXT, label: 'Autre : écrire en clair' },
]
const medicationOptions = (list: Medication[]) => [
  ...list.map((m) => ({ value: m.id, label: medicationName(m) })),
  { value: FREE_TEXT, label: 'Autre : écrire en clair' },
]

function DiagnosisField({ label, value, options, onChange, onRemove }: {
  label: string
  value: DiagnosisInput
  options: { value: string; label: string }[]
  onChange: (v: DiagnosisInput) => void
  onRemove?: () => void
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <SelectField
        className="min-w-72 flex-1"
        label={label}
        placeholder="— choisir —"
        options={options}
        value={value.diagnosisId}
        onChange={(e) => onChange({ diagnosisId: e.target.value, freeText: e.target.value === FREE_TEXT ? value.freeText : '' })}
      />
      {value.diagnosisId === FREE_TEXT && (
        <TextField className="min-w-60 flex-1" label={`${label} (en clair)`} maxLength={200}
          value={value.freeText} onChange={(e) => onChange({ ...value, freeText: e.target.value })} />
      )}
      {onRemove && <Button variant="outline" onClick={onRemove} aria-label={`Retirer : ${label}`}>Retirer</Button>}
    </div>
  )
}

function ItemFields({ index, value, options, onChange, onRemove }: {
  index: number
  value: ItemInput
  options: { value: string; label: string }[]
  onChange: (v: ItemInput) => void
  onRemove: () => void
}) {
  const n = index + 1
  const set = (key: keyof ItemInput) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value })
  return (
    <li className="space-y-2 rounded-sm border border-slate-200 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <SelectField className="min-w-72 flex-1" label={`Médicament ${n}`} placeholder="— choisir —" options={options}
          value={value.medicationId} onChange={set('medicationId')} />
        {value.medicationId === FREE_TEXT && (
          <TextField className="min-w-60 flex-1" label={`Médicament ${n} (en clair)`} maxLength={200}
            value={value.freeText} onChange={set('freeText')} />
        )}
        <Button variant="outline" onClick={onRemove} aria-label={`Retirer le médicament ${n}`}>Retirer</Button>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <TextField label={`Dose ${n}`} placeholder="ex. 1 comprimé" maxLength={100} value={value.dosage} onChange={set('dosage')} />
        <TextField label={`Fréquence ${n}`} placeholder="ex. 3 fois par jour" maxLength={100} value={value.frequency} onChange={set('frequency')} />
        <TextField label={`Voie ${n}`} placeholder="ex. orale" maxLength={50} value={value.route} onChange={set('route')} />
        <TextField label={`Durée ${n}`} placeholder="ex. 5 jours" maxLength={50} value={value.duration} onChange={set('duration')} />
        <TextField label={`Quantité ${n}`} placeholder="ex. 1 boîte" maxLength={50} value={value.quantity} onChange={set('quantity')} />
      </div>
      <TextField label={`Consigne ${n}`} placeholder="ex. après le repas" maxLength={200} value={value.instructions} onChange={set('instructions')} />
    </li>
  )
}

interface ConsultationEditorProps {
  values: ConsultationFormValues
  onChange: (values: ConsultationFormValues) => void
  /** Boutons et messages du bas du formulaire. */
  footer: ReactNode
  /** Vrai pendant un enregistrement : la saisie est figée pour ne rien perdre. */
  disabled?: boolean
  facilityId: string
  /** Constantes du patient, à compléter sur place. */
  vitals: ReactNode
  /** Demandes d'examens et d'hospitalisation. */
  requests: ReactNode
  /** Faux aux urgences : les soins s'y prescrivent dans le dossier du passage. */
  withCares: boolean
  showCareIssues: boolean
  /** Montre l'ordonnance telle que le patient la recevra. */
  onPreview: () => void
}

/** Formulaire du brouillon, dans l'ordre d'une consultation : de l'anamnèse à la conduite à tenir. */
export function ConsultationEditor({
  values, onChange, footer, disabled = false, facilityId, vitals, requests, withCares, showCareIssues, onPreview,
}: ConsultationEditorProps) {
  const diagnoses = useDiagnoses()
  const medications = useMedications()
  const [diagOptions, medOptions] = [diagnosisOptions(diagnoses.data ?? []), medicationOptions(medications.data ?? [])]
  const set = <K extends keyof ConsultationFormValues>(key: K, value: ConsultationFormValues[K]) => onChange({ ...values, [key]: value })
  const listError = diagnoses.error ?? medications.error
  // Les listes doivent être là avant d'afficher les choix déjà enregistrés.
  if (listError) return <p role="alert" className="text-sm text-red-800">{listError.message}</p>
  if (diagnoses.isPending || medications.isPending) return <p className="text-slate-600">Chargement des listes…</p>

  return (
    <form className="space-y-4" onSubmit={(e) => e.preventDefault()}>
      <fieldset disabled={disabled} className="space-y-4">
      <Section title="Anamnèse">
        <TextArea label="Motif de consultation" rows={2} maxLength={500} value={values.reason} onChange={(v) => set('reason', v)} />
        <TextArea label="Histoire de la maladie" rows={5} maxLength={10000} value={values.historyOfIllness} onChange={(v) => set('historyOfIllness', v)} />
      </Section>

      <Section title="Constantes">{vitals}</Section>

      <Section title="Examen clinique">
        <TextArea label="Examen et observation" rows={6} maxLength={10000} value={values.clinicalNotes} onChange={(v) => set('clinicalNotes', v)} />
      </Section>

      <Section title="Diagnostics">
        <DiagnosisField label="Diagnostic principal" value={values.primary} options={diagOptions} onChange={(v) => set('primary', v)} />
        {values.secondary.map((d, i) => (
          <DiagnosisField
            key={i}
            label={`Diagnostic secondaire ${i + 1}`}
            value={d}
            options={diagOptions}
            onChange={(v) => set('secondary', values.secondary.map((x, j) => (j === i ? v : x)))}
            onRemove={() => set('secondary', values.secondary.filter((_, j) => j !== i))}
          />
        ))}
        {values.secondary.length < 9 && (
          <Button variant="dark" icon="plus" onClick={() => set('secondary', [...values.secondary, EMPTY_DIAGNOSIS])}>
            Ajouter un diagnostic secondaire
          </Button>
        )}
      </Section>

      {withCares && (
        <Section title="Plan de traitement : soins à faire">
          <CaresFields cares={values.cares} facilityId={facilityId} showIssues={showCareIssues} onChange={(v) => set('cares', v)} />
        </Section>
      )}

      <Section title="Ordonnance">
        {values.items.length === 0 && <p className="text-sm text-slate-600">Aucun médicament prescrit.</p>}
        <ol className="space-y-3">
          {values.items.map((item, i) => (
            <ItemFields
              key={i}
              index={i}
              value={item}
              options={medOptions}
              onChange={(v) => set('items', values.items.map((x, j) => (j === i ? v : x)))}
              onRemove={() => set('items', values.items.filter((_, j) => j !== i))}
            />
          ))}
        </ol>
        {values.items.length < 20 && (
          <Button variant="dark" icon="plus" onClick={() => set('items', [...values.items, EMPTY_ITEM])}>
            Ajouter un médicament
          </Button>
        )}
        {values.items.length > 0 && (
          <TextArea label="Consignes de l’ordonnance" rows={2} maxLength={1000} value={values.prescriptionInstructions}
            onChange={(v) => set('prescriptionInstructions', v)} />
        )}
        {values.items.length > 0 && <Button variant="outline" onClick={onPreview}>Voir l’ordonnance</Button>}
      </Section>

      <Section title="Examens et hospitalisation">{requests}</Section>

      <Section title="Conduite à tenir">
        <TextArea label="Conduite à tenir" rows={3} maxLength={4000} value={values.treatmentPlan} onChange={(v) => set('treatmentPlan', v)} />
        <TextField className="max-w-60" type="date" label="Date de contrôle (facultative)" value={values.followUpDate}
          onChange={(e) => set('followUpDate', e.target.value)} />
      </Section>

      </fieldset>
      {footer}
    </form>
  )
}
