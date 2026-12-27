import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Button } from '@/core/ui/Button'
import { EMPTY_VITAL_FORM, type VitalFormValues, type VitalMeasures } from '../types'
import { computeBmi, fr, parseMeasure, toMeasures, vitalFlags, type Flag, type FormProblem } from './vitalValues'

interface MeasureFieldProps {
  name: keyof VitalFormValues
  label: string
  unit: string
  value: string
  onChange: (value: string) => void
  onFocusChange: (focused: boolean) => void
  invalid: boolean
  errorId: string
  flag?: Flag
}

function FlagText({ flag }: { flag?: Flag }) {
  if (!flag) return null
  return (
    <span className="mt-0.5 block text-xs font-semibold text-red-800">
      <span aria-hidden="true">{flag === 'high' ? '▲ ' : '▼ '}</span>
      {flag === 'high' ? 'Élevée (repère adulte)' : 'Basse (repère adulte)'}
    </span>
  )
}

function MeasureField({ name, label, unit, value, onChange, onFocusChange, invalid, errorId, flag }: MeasureFieldProps) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-(--mod)">{label}</label>
      <div className="flex items-center gap-1.5">
        <input
          id={id}
          name={name}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => onFocusChange(true)}
          onBlur={() => onFocusChange(false)}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          className="w-24 rounded-sm border border-slate-300 bg-[color-mix(in_oklab,var(--mod)_6%,white)] px-3 py-2 text-right text-slate-900 outline-none focus:border-(--mod) focus:bg-white focus:ring-2 focus:ring-[color-mix(in_oklab,var(--mod)_25%,transparent)] aria-invalid:border-red-700"
        />
        <span className="text-sm text-slate-600">{unit}</span>
      </div>
      <FlagText flag={flag} />
    </div>
  )
}

interface VitalSignsFormProps {
  initialValues?: VitalFormValues
  /** Patient de 15 ans ou plus : on signale les valeurs hors repères adultes. */
  isAdult: boolean
  submitLabel: string
  /** Écran où mène « Annuler » ; dans une fenêtre, utiliser `onCancel`. */
  cancelTo?: string
  onCancel?: () => void
  submitting: boolean
  serverError: string | null
  onSubmit: (measures: VitalMeasures) => void
  /** Boutons en plus (ex. « Saisie sur le mauvais patient »). */
  extraActions?: ReactNode
}

/** Formulaire de prise des constantes (unités fixes, virgule acceptée). */
export function VitalSignsForm({
  initialValues = EMPTY_VITAL_FORM,
  isAdult,
  submitLabel,
  cancelTo = '/constantes',
  onCancel,
  submitting,
  serverError,
  onSubmit,
  extraActions,
}: VitalSignsFormProps) {
  const [values, setValues] = useState(initialValues)
  const [problem, setProblem] = useState<FormProblem | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // Pas d'alerte sur le champ en cours de saisie (« 1 » vers « 120 » afficherait « basse »).
  const [focused, setFocused] = useState<keyof VitalFormValues | null>(null)
  const focusHandler = (name: keyof VitalFormValues) => (isFocused: boolean) =>
    setFocused((current) => (isFocused ? name : current === name ? null : current))
  const errorId = useId()

  const set = (name: keyof VitalFormValues) => (value: string) => {
    setValues((v) => ({ ...v, [name]: value }))
    if (problem?.field === name) setProblem(null)
  }
  const num = (name: keyof VitalFormValues) => {
    if (focused === name) return null
    const n = parseMeasure(values[name])
    return n === null || Number.isNaN(n) ? null : n
  }
  const flags = vitalFlags(
    {
      temperature: num('temperature'),
      systolic_bp: num('systolicBp'),
      diastolic_bp: num('diastolicBp'),
      heart_rate: num('heartRate'),
      respiratory_rate: num('respiratoryRate'),
      oxygen_saturation: num('oxygenSaturation'),
    },
    isAdult,
  )
  const settled = (name: keyof VitalFormValues) => {
    const n = parseMeasure(values[name])
    return n === null || Number.isNaN(n) ? null : n
  }
  const bmi = computeBmi(settled('weight'), settled('height'))

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const result = toMeasures(values)
    if ('problem' in result) {
      setProblem(result.problem)
      formRef.current?.querySelector<HTMLElement>(`[name="${result.problem.field}"]`)?.focus()
      return
    }
    onSubmit(result.measures)
  }

  const field = (name: keyof VitalFormValues, label: string, unit: string, flag?: Flag) => (
    <MeasureField
      name={name}
      label={label}
      unit={unit}
      value={values[name]}
      onChange={set(name)}
      onFocusChange={focusHandler(name)}
      invalid={problem?.field === name}
      errorId={errorId}
      flag={flag}
    />
  )
  const error = problem?.message ?? serverError

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-6">
      <div className="grid grid-cols-2 gap-x-8 gap-y-5 md:grid-cols-4">
        {field('temperature', 'Température', '°C', flags.temperature)}
        <fieldset className="md:col-span-2">
          <legend className="mb-1 block text-sm font-semibold text-(--mod)">Tension artérielle</legend>
          <div className="flex items-center gap-1.5">
            <MeasureField name="systolicBp" label="Maxima" unit="/" value={values.systolicBp} onChange={set('systolicBp')}
                          onFocusChange={focusHandler('systolicBp')}
                          invalid={problem?.field === 'systolicBp'} errorId={errorId} />
            <MeasureField name="diastolicBp" label="Minima" unit="mmHg" value={values.diastolicBp} onChange={set('diastolicBp')}
                          onFocusChange={focusHandler('diastolicBp')}
                          invalid={problem?.field === 'diastolicBp'} errorId={errorId} />
          </div>
          <FlagText flag={flags.bp} />
        </fieldset>
        {field('heartRate', 'Pouls', 'bpm', flags.heartRate)}
        {field('respiratoryRate', 'Fréquence respiratoire', '/min', flags.respiratoryRate)}
        {field('oxygenSaturation', 'Saturation (SpO₂)', '%', flags.oxygenSaturation)}
        {field('weight', 'Poids', 'kg')}
        {field('height', 'Taille', 'cm')}
        <div>
          <p className="mb-1 text-sm font-semibold text-(--mod)">IMC (calculé)</p>
          <p className="py-2 text-lg text-slate-900" aria-live="polite">{bmi === null ? '—' : fr(bmi)}</p>
        </div>
      </div>

      <div>
        <label htmlFor={`${errorId}-notes`} className="mb-1 block text-sm font-semibold text-(--mod)">Remarque</label>
        <textarea
          id={`${errorId}-notes`}
          name="notes"
          rows={2}
          maxLength={500}
          value={values.notes}
          onChange={(e) => set('notes')(e.target.value)}
          className="w-full rounded-sm border border-slate-300 bg-[color-mix(in_oklab,var(--mod)_6%,white)] px-3 py-2 text-slate-900 outline-none focus:border-(--mod) focus:bg-white"
        />
      </div>

      {error && <p id={errorId} role="alert" className="text-sm font-medium text-red-800">{error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="module" disabled={submitting}>{submitting ? 'Enregistrement…' : submitLabel}</Button>
        {onCancel
          ? <Button variant="outline" disabled={submitting} onClick={onCancel}>Annuler</Button>
          : <Link to={cancelTo} className="rounded-sm px-3 py-2 text-sm font-medium text-slate-700 underline hover:bg-slate-100">Annuler</Link>}
        {extraActions}
      </div>
    </form>
  )
}
