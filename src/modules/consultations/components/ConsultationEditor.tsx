import { useId, useState, type ReactNode } from 'react'
import { DiagnosisPicker, MedicationPicker } from '@/core/references/pickers'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { CaresFields } from './CaresFields'
import { drugOfItem, medicationName, renewItems } from './consultationForm'
import { PastPrescriptions } from './PastPrescriptions'
import { SafetyAlerts } from './SafetyAlerts'
import {
  newDiagnosis, newItem,
  type ConsultationFormValues, type DiagnosisInput, type ItemInput, type PastPrescription, type SafetyAlert,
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

function DiagnosisField({ label, value, onChange, onRemove }: {
  label: string
  value: DiagnosisInput
  onChange: (v: DiagnosisInput) => void
  onRemove?: () => void
}) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <DiagnosisPicker
        className="min-w-72 flex-1"
        label={label}
        value={{ id: value.diagnosisId || null, freeText: value.freeText }}
        selected={value.diagnosisId ? { id: value.diagnosisId, code: value.code, name: value.name } : null}
        onPendingText={(pending) => onChange({ ...value, pending })}
        onChange={({ id, freeText, row }) =>
          onChange({ ...value, diagnosisId: id ?? '', code: row?.code ?? '', name: row?.name ?? '', freeText, pending: '' })}
      />
      {onRemove && <Button className="mt-6" variant="outline" onClick={onRemove} aria-label={`Retirer : ${label}`}>Retirer</Button>}
    </div>
  )
}

const FREQUENCIES = ['1 fois par jour', '2 fois par jour', '3 fois par jour', '4 fois par jour', 'le matin', 'le soir', 'toutes les 8 heures',
  'toutes les 12 heures', 'en cas de douleur ou de fièvre', '1 fois par semaine', 'dose unique']
const ROUTES = ['orale', 'intramusculaire', 'intraveineuse', 'sous-cutanée', 'rectale', 'vaginale', 'cutanée', 'inhalée', 'dans l’œil', 'dans l’oreille', 'dans le nez']
const DURATIONS = ['1 jour', '3 jours', '5 jours', '7 jours', '10 jours', '14 jours', '1 mois', '3 mois']
const LISTS = { 'rx-frequences': FREQUENCIES, 'rx-voies': ROUTES, 'rx-durees': DURATIONS }

function ItemFields({ index, value, alerts, onChange, onRemove }: {
  index: number
  value: ItemInput
  alerts: SafetyAlert[]
  onChange: (v: ItemInput) => void
  onRemove: () => void
}) {
  const n = index + 1
  const set = (key: keyof ItemInput) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value })
  return (
    <li className="space-y-2 rounded-sm border border-slate-200 p-3">
      <div className="flex flex-wrap items-start gap-2">
        <MedicationPicker
          className="min-w-72 flex-1"
          label={`Médicament ${n}`}
          value={{ id: value.medicationId || null, freeText: value.freeText }}
          selected={value.medicationId ? { id: value.medicationId, name: value.name } : null}
          onPendingText={(pending) => onChange({ ...value, pending })}
          onChange={({ id, freeText, row }) =>
            onChange({ ...value, medicationId: id ?? '', name: row ? medicationName(row) : '', freeText, pending: '' })}
        />
        <Button className="mt-6" variant="outline" onClick={onRemove} aria-label={`Retirer le médicament ${n}`}>Retirer</Button>
      </div>
      <SafetyAlerts alerts={alerts} />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <TextField label={`Dose ${n}`} placeholder="ex. 1 comprimé" maxLength={100} value={value.dosage} onChange={set('dosage')} />
        <TextField label={`Fréquence ${n}`} list="rx-frequences" placeholder="ex. 3 fois par jour" maxLength={100} value={value.frequency} onChange={set('frequency')} />
        <TextField label={`Voie ${n}`} list="rx-voies" placeholder="ex. orale" maxLength={50} value={value.route} onChange={set('route')} />
        <TextField label={`Durée ${n}`} list="rx-durees" placeholder="ex. 5 jours" maxLength={50} value={value.duration} onChange={set('duration')} />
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
  patientId: string
  /** Contrôle des contre-indications ; `drugs` : le médicament de chaque ligne contrôlée. */
  safety: { alerts: SafetyAlert[]; drugs: string[]; needed: boolean; current: boolean }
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
  values, onChange, footer, disabled = false, facilityId, patientId, safety, vitals, requests, withCares, showCareIssues, onPreview,
}: ConsultationEditorProps) {
  const [renewed, setRenewed] = useState('')
  const set = <K extends keyof ConsultationFormValues>(key: K, value: ConsultationFormValues[K]) => onChange({ ...values, [key]: value })
  // Par médicament et non par rang : les alertes affichées peuvent dater d'avant le retrait d'une ligne.
  const alertsOf = (item: ItemInput) => {
    const drug = drugOfItem(item)
    return drug === '' ? [] : safety.alerts.filter((a) => a.kind === 'ITEM' && safety.drugs[a.index - 1] === drug)
  }

  function renew(past: PastPrescription) {
    const { items, added, skipped } = renewItems(values.items, past)
    onChange({ ...values, items, prescriptionInstructions: values.prescriptionInstructions || (past.instructions ?? '') })
    setRenewed(added === 0 ? 'Ces médicaments sont déjà sur l’ordonnance.'
      : `${added > 1 ? `${added} médicaments ajoutés` : '1 médicament ajouté'}${skipped > 0 ? `, ${skipped} non repris (déjà sur l’ordonnance, ou plus de 20 lignes)` : ''}. Relisez les doses et les durées.`)
  }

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
        <DiagnosisField label="Diagnostic principal" value={values.primary} onChange={(v) => set('primary', v)} />
        {values.secondary.map((d, i) => (
          <DiagnosisField
            key={d.key}
            label={`Diagnostic associé ${i + 1}`}
            value={d}
            onChange={(v) => set('secondary', values.secondary.map((x, j) => (j === i ? v : x)))}
            onRemove={() => set('secondary', values.secondary.filter((_, j) => j !== i))}
          />
        ))}
        {values.secondary.length < 9 && (
          <Button variant="dark" icon="plus" onClick={() => set('secondary', [...values.secondary, newDiagnosis()])}>
            Ajouter un diagnostic associé
          </Button>
        )}
      </Section>

      {withCares && (
        <Section title="Plan de traitement : soins à faire">
          <CaresFields cares={values.cares} facilityId={facilityId} showIssues={showCareIssues} onChange={(v) => set('cares', v)} />
          <SafetyAlerts alerts={safety.alerts.filter((a) => a.kind === 'CARE')} />
        </Section>
      )}

      <Section title="Ordonnance">
        <PastPrescriptions patientId={patientId} onRenew={renew} />
        {renewed && <p role="status" className="text-sm text-slate-800">{renewed}</p>}
        {Object.entries(LISTS).map(([id, list]) => <datalist key={id} id={id}>{list.map((x) => <option key={x} value={x} />)}</datalist>)}
        {values.items.length === 0 && <p className="text-sm text-slate-600">Aucun médicament prescrit.</p>}
        <ol className="space-y-3">
          {values.items.map((item, i) => (
            <ItemFields
              key={item.key}
              index={i}
              value={item}
              alerts={alertsOf(item)}
              onChange={(v) => set('items', values.items.map((x, j) => (j === i ? v : x)))}
              onRemove={() => set('items', values.items.filter((_, j) => j !== i))}
            />
          ))}
        </ol>
        {values.items.length < 20 && (
          <Button variant="dark" icon="plus" onClick={() => set('items', [...values.items, newItem()])}>
            Ajouter un médicament
          </Button>
        )}
        {values.items.length > 0 && (
          <TextArea label="Consignes de l’ordonnance" rows={2} maxLength={1000} value={values.prescriptionInstructions}
            onChange={(v) => set('prescriptionInstructions', v)} />
        )}
        <SafetyAlerts alerts={safety.alerts.filter((a) => a.kind === 'PATIENT')} />
        {safety.needed && (
          <p className="text-sm text-slate-600">
            {!safety.current ? 'Contrôle des contre-indications…'
              : safety.alerts.length === 0 ? 'Contrôle fait : aucune alerte connue.' : 'Contrôle fait : lisez les alertes.'}
            {' '}Aide encore à valider par le pharmacien ; l’allaitement n’est pas contrôlé.
          </p>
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
