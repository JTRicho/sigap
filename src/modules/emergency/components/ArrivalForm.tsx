import { useState } from 'react'
import { Link } from 'react-router'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { optionalTime } from '@/modules/hospitalization/components/hospitalizationDisplay'
import { Notice } from '@/modules/hospitalization/components/Parts'
import { GENDER_LABELS } from '@/modules/patients/types'
import { useRequestId } from '@/modules/hospitalization/hooks/useStayRecord'
import type { ArrivalFields, ArrivalMode } from '../types'
import { ARRIVAL_LABELS } from './emergencyDisplay'

export interface ArrivalSubmit extends ArrivalFields {
  allergies: string
  gender: string
  age: number
  ageMonths?: number
  requestId: string
}

/** Arrivée aux urgences ; « unknown » : patient sans identité, on demande seulement son sexe et son âge estimé. */
export function ArrivalForm({ unknown, pending, mutation, onSubmit }: {
  unknown: boolean
  pending: boolean
  mutation: { error: Error | null; reset: () => void }
  onSubmit: (v: ArrivalSubmit) => void
}) {
  const request = useRequestId(mutation)
  const [reason, setReason] = useState('')
  const [mode, setMode] = useState<ArrivalMode | ''>('')
  const [time, setTime] = useState('')
  const [accompaniedBy, setAccompaniedBy] = useState('')
  const [allergies, setAllergies] = useState('')
  const [gender, setGender] = useState('')
  const [age, setAge] = useState('')
  const [months, setMonths] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const error = problem ?? mutation.error?.message
  // Réponse perdue : l'arrivée est peut-être enregistrée. On renvoie la même saisie, sans la changer.
  const unsure = mutation.error !== null && !(mutation.error instanceof ServiceError && mutation.error.code !== null)
  const years = /^\d{1,3}$/.test(age.trim()) ? Number(age) : null
  const baby = unknown && years !== null && years < 2

  function submit() {
    if (pending) return
    if (unknown && !gender) return setProblem('Indiquez le sexe du patient, ou « Indéterminé ».')
    if (unknown && (years === null || years > 120)) return setProblem('Indiquez un âge estimé, de 0 à 120 ans.')
    const ageMonths = /^\d{1,2}$/.test(months.trim()) ? Number(months) : null
    if (baby && (ageMonths === null || Math.floor(ageMonths / 12) !== years)) {
      return setProblem(years === 0 ? 'Avant 1 an, indiquez l’âge en mois, de 0 à 11.' : 'À 1 an, indiquez l’âge total en mois, de 12 à 23.')
    }
    if (reason.trim() === '') return setProblem('Indiquez le motif de l’arrivée.')
    if (!mode) return setProblem('Indiquez comment le patient est arrivé.')
    setProblem(null)
    onSubmit({ reason, mode, arrivedAt: optionalTime(time), accompaniedBy, allergies, gender, age: years ?? 0,
               ageMonths: baby ? (ageMonths ?? undefined) : undefined, requestId: request.id })
  }
  // Une saisie corrigée après un refus de la base est un nouvel envoi.
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); request.onEdit() }

  return (
    <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <fieldset disabled={pending || unsure} className="grid gap-4 md:grid-cols-2">
        {unknown && (
          <>
            <SelectField label="Sexe" placeholder="— choisir —" value={gender}
              options={Object.entries(GENDER_LABELS).map(([value, label]) => ({ value, label }))} onChange={(e) => change(setGender)(e.target.value)} />
            <div className="flex gap-3">
              <TextField className="w-40" label="Âge estimé (années)" inputMode="numeric" value={age} onChange={(e) => change(setAge)(e.target.value)} />
              {baby && <TextField className="w-40" label="Âge total en mois" inputMode="numeric" value={months} onChange={(e) => change(setMonths)(e.target.value)} />}
            </div>
          </>
        )}
        <TextField className="md:col-span-2" label="Motif de l’arrivée" maxLength={200} value={reason} autoFocus={!unknown}
          placeholder="ex. accident de moto, difficulté à respirer" onChange={(e) => change(setReason)(e.target.value)} />
        <SelectField label="Comment est-il arrivé ?" placeholder="— choisir —" value={mode}
          options={Object.entries(ARRIVAL_LABELS).map(([value, label]) => ({ value, label }))}
          onChange={(e) => change(setMode)(e.target.value as ArrivalMode | '')} />
        <TextField label="Heure d’arrivée (vide = maintenant)" type="datetime-local" value={time} onChange={(e) => change(setTime)(e.target.value)} />
        <TextField label="Accompagné par, téléphone (facultatif)" maxLength={200} value={accompaniedBy} onChange={(e) => change(setAccompaniedBy)(e.target.value)} />
        {!unknown && <TextField label="Allergies connues (facultatif)" maxLength={500} value={allergies} onChange={(e) => change(setAllergies)(e.target.value)} />}
      </fieldset>
      {error && (
        <Notice tone="error">
          <p>{error}</p>
          {unsure && <p className="mt-1">L’arrivée est peut-être déjà enregistrée : renvoyez-la telle quelle, elle ne sera pas comptée deux fois.</p>}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="module" disabled={pending}>{pending ? 'Enregistrement…' : unsure ? 'Renvoyer' : 'Enregistrer l’arrivée'}</Button>
        <Link to="/urgences" className="text-sm underline">Annuler</Link>
      </div>
    </form>
  )
}
