import { useState, type FormEvent } from 'react'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { useChangeVisitType, useVisitTypes } from '../hooks/useQueues'
import { reorientationText, unavailableText } from './visitTypes'

interface Props {
  facilityId: string
  encounterId: string
  currentTypeId: string | null
  patientName: string
  onDone: (text: string) => void
  onCancel: () => void
}

/** Changer le type de venue d'un patient déjà dans la file : il repart vers le praticien qui convient. */
export function ReorientForm({ facilityId, encounterId, currentTypeId, patientName, onDone, onCancel }: Props) {
  const types = useVisitTypes(facilityId)
  const change = useChangeVisitType()
  const [typeId, setTypeId] = useState('')
  const options = (types.data ?? []).filter((t) => t.id !== currentTypeId)
  const chosen = options.find((t) => t.id === typeId)
  const unavailable = chosen ? unavailableText(chosen) : null

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!chosen) return
    // mutateAsync : le patient peut quitter cette colonne (retour à la caisse) avant la réponse.
    change
      .mutateAsync({ encounterId, visitTypeId: chosen.id, currentTypeId })
      .then((r) => onDone(reorientationText(patientName, r)))
      .catch(() => undefined) // le refus s'affiche via change.error
  }

  return (
    <form onSubmit={submit} aria-label={`Réorienter ${patientName}`} className="space-y-2 text-sm">
      {types.isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : types.isError ? (
        <p role="alert" className="text-red-800">{types.error.message}</p>
      ) : (
        <SelectField label="Nouveau type de venue" value={typeId} placeholder="— choisir —" required
          onChange={(e) => { setTypeId(e.target.value); change.reset() }}
          options={options.map((t) => ({ value: t.id, label: t.name }))} />
      )}
      {unavailable && <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-2 text-amber-950">{unavailable}</p>}
      {change.error && <p role="alert" className="text-red-800">{change.error.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="module" disabled={!chosen || change.isPending}>Confirmer</Button>
        <Button type="button" variant="outline" disabled={change.isPending} onClick={onCancel}>Retour</Button>
      </div>
    </form>
  )
}
