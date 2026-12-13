import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { birthDateFromAge, formatAge, formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Icon } from '@/core/ui/Icon'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { usePatientDuplicates } from '../hooks/usePatients'
import { validatePatientForm, type FormProblem } from './validatePatientForm'
import {
  BLOOD_GROUPS,
  GENDER_LABELS,
  MARITAL_STATUS_LABELS,
  type Gender,
  type PatientFormValues,
} from '../types'
import { patientFullName } from './patientDisplay'

interface PatientFormProps {
  initialValues: PatientFormValues
  /** Création : on cherche les doublons possibles pendant la saisie. */
  checkDuplicates: boolean
  submitLabel: string
  cancelTo: string
  submitting: boolean
  serverError: string | null
  onSubmit: (values: PatientFormValues) => void
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-slate-200 pt-4">
      <legend className="pr-3 text-base font-semibold text-slate-800">{title}</legend>
      <div className="mt-2 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>
    </fieldset>
  )
}

/** Formulaire de la fiche patient (création et modification). */
export function PatientForm({
  initialValues,
  checkDuplicates,
  submitLabel,
  cancelTo,
  submitting,
  serverError,
  onSubmit,
}: PatientFormProps) {
  const [values, setValues] = useState(initialValues)
  const [ageInput, setAgeInput] = useState('')
  const [problem, setProblem] = useState<FormProblem | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const genderGroupId = useId()
  const errorId = useId()
  const duplicates = usePatientDuplicates(values, checkDuplicates)
  const today = todayIso()

  function set<K extends keyof PatientFormValues>(key: K, value: PatientFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }))
  }

  function applyAge(raw: string) {
    setAgeInput(raw)
    const age = Number(raw)
    if (raw.trim() !== '' && Number.isInteger(age) && age >= 0 && age <= 120) {
      setValues((prev) => ({ ...prev, birthDate: birthDateFromAge(age, today), birthDateIsEstimated: true }))
    } else {
      // Âge effacé ou invalide : on retire la date estimée qu'il avait produite.
      setValues((prev) => (prev.birthDateIsEstimated ? { ...prev, birthDate: '', birthDateIsEstimated: false } : prev))
    }
  }

  /** Attributs d'accessibilité d'un champ, selon qu'il est fautif ou non. */
  function fieldProps(name: keyof PatientFormValues) {
    const invalid = problem?.field === name
    return { name, 'aria-invalid': invalid || undefined, 'aria-describedby': invalid ? errorId : undefined }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const found = validatePatientForm(values, today)
    setProblem(found)
    if (found) {
      // Le curseur va directement sur le champ à corriger.
      formRef.current?.querySelector<HTMLElement>(`[name="${found.field}"]`)?.focus()
      return
    }
    onSubmit(values)
  }

  const error = problem?.message ?? serverError
  const possibleDuplicates = checkDuplicates ? (duplicates.data ?? []) : []

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-6">
      {possibleDuplicates.length > 0 && (
        <div role="status" className="rounded-sm border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold">
            <Icon name="alert" className="size-4" />
            Ce patient existe peut-être déjà. Vérifiez avant d'en créer un nouveau (le dossier s'ouvre dans un nouvel onglet) :
          </p>
          <ul className="mt-2 space-y-1">
            {possibleDuplicates.map((p) => (
              <li key={p.id}>
                <Link to={`/patients/${p.id}`} target="_blank" rel="noopener" className="font-medium underline">
                  {patientFullName(p)}
                </Link>{' '}
                — {p.patient_number}, né(e) le {formatDate(p.birth_date)}
                {p.phone ? `, ${p.phone}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Section title="Identité">
        <TextField label="Nom *" {...fieldProps('lastName')} value={values.lastName} onChange={(e) => set('lastName', e.target.value)} autoComplete="off" required />
        <TextField label="Prénom *" {...fieldProps('firstName')} value={values.firstName} onChange={(e) => set('firstName', e.target.value)} autoComplete="off" required />
        <TextField label="Autres prénoms" value={values.middleName} onChange={(e) => set('middleName', e.target.value)} autoComplete="off" />

        <div role="radiogroup" aria-labelledby={genderGroupId} aria-required="true" aria-invalid={problem?.field === 'gender' || undefined}>
          <p id={genderGroupId} className="mb-1 text-sm font-semibold text-(--mod)">Sexe *</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 py-2">
            {(['F', 'M', 'U'] as Gender[]).map((g) => (
              <label key={g} className="inline-flex items-center gap-1.5 text-slate-800">
                <input
                  type="radio"
                  name="gender"
                  required
                  value={g}
                  checked={values.gender === g}
                  onChange={() => set('gender', g)}
                  className="size-4 accent-(--mod)"
                />
                {GENDER_LABELS[g]}
              </label>
            ))}
          </div>
        </div>

        <div>
          <TextField
            label="Date de naissance *"
            {...fieldProps('birthDate')}
            type="date"
            max={today}
            min="1900-01-01"
            value={values.birthDate}
            onChange={(e) => {
              setAgeInput('')
              setValues((prev) => ({ ...prev, birthDate: e.target.value, birthDateIsEstimated: false }))
            }}
          />
          {values.birthDate && (
            <p className="mt-1 text-xs text-slate-600">
              {formatAge(values.birthDate, values.birthDateIsEstimated, today)}
              {values.birthDateIsEstimated ? ' (date estimée)' : ''}
            </p>
          )}
        </div>
        <TextField
          label="Ou âge estimé (en années)"
          type="number"
          inputMode="numeric"
          min={0}
          max={120}
          value={ageInput}
          onChange={(e) => applyAge(e.target.value)}
        />
        <TextField label="Téléphone" {...fieldProps('phone')} type="tel" inputMode="tel" placeholder="+229 01 97 00 00 00" value={values.phone} onChange={(e) => set('phone', e.target.value)} />

        <TextField label="Lieu de naissance" value={values.birthPlace} onChange={(e) => set('birthPlace', e.target.value)} />
        <TextField label="Nationalité" value={values.nationality} onChange={(e) => set('nationality', e.target.value)} />
        <SelectField
          label="Situation matrimoniale"
          value={values.maritalStatus}
          onChange={(e) => set('maritalStatus', e.target.value)}
          options={Object.entries(MARITAL_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <TextField label="Profession" value={values.occupation} onChange={(e) => set('occupation', e.target.value)} />
        <SelectField
          label="Groupe sanguin"
          value={values.bloodGroup}
          onChange={(e) => set('bloodGroup', e.target.value)}
          options={BLOOD_GROUPS.map((g) => ({ value: g, label: g }))}
          placeholder="Inconnu"
        />
      </Section>

      <Section title="Coordonnées">
        <TextField label="E-mail" type="email" value={values.email} onChange={(e) => set('email', e.target.value)} />
        <TextField label="Adresse (quartier, ville)" value={values.address} onChange={(e) => set('address', e.target.value)} />
      </Section>

      <Section title="Personne à prévenir">
        <TextField label="Nom complet" {...fieldProps('contactName')} value={values.contactName} onChange={(e) => set('contactName', e.target.value)} />
        <TextField label="Lien (époux, mère…)" value={values.contactRelationship} onChange={(e) => set('contactRelationship', e.target.value)} />
        <TextField label="Téléphone de la personne" {...fieldProps('contactPhone')} type="tel" inputMode="tel" value={values.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} />
      </Section>

      {error && (
        <p id={errorId} role="alert" className="rounded-sm border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      <div className="flex items-center gap-3 border-t border-slate-200 pt-4">
        <Button type="submit" variant="module" disabled={submitting}>
          {submitting ? 'Enregistrement…' : submitLabel}
        </Button>
        <Link to={cancelTo} className="text-sm font-medium text-slate-600 hover:underline">
          Annuler
        </Link>
        <span className="ml-auto text-xs text-slate-500">* champ obligatoire</span>
      </div>
    </form>
  )
}
