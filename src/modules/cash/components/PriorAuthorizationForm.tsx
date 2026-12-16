import { useState, type FormEvent } from 'react'
import { useCan } from '@/core/auth/useAuth'
import { Button } from '@/core/ui/Button'
import { TextField } from '@/core/ui/TextField'
import { useSetPriorAuthorization } from '../hooks/useCash'

interface Props {
  invoiceId: string
  current: string | null
}

/**
 * Saisie du n° de bon de prise en charge d'une facture assurée (facultatif).
 * Le caissier le note une fois ; ensuite, seul un responsable qui valide les factures
 * (directeur financier) peut le corriger ou l'effacer. Le changement est tracé.
 * À n'afficher que pour une facture assurée et non annulée. Hors zone imprimée.
 */
export function PriorAuthorizationForm({ invoiceId, current }: Props) {
  const canCreate = useCan('billing.create')
  const canValidate = useCan('billing.validate')
  const save = useSetPriorAuthorization()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [saved, setSaved] = useState(false)

  if (!canCreate && !canValidate) return null
  const canEdit = current === null || canValidate

  function open() {
    setValue(current ?? '')
    setSaved(false)
    save.reset()
    setEditing(true)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (save.isPending) return
    save.mutate(
      { invoiceId, number: value },
      { onSuccess: () => { setEditing(false); setSaved(true) } },
    )
  }

  if (!editing) {
    return (
      <div className="space-y-1 text-sm print:hidden">
        {saved && <p role="status" className="text-green-800">N° de bon de prise en charge enregistré.</p>}
        {canEdit ? (
          <Button type="button" variant="outline" onClick={open}>
            {current === null ? 'Noter le n° de bon de prise en charge' : 'Corriger le n° de bon de prise en charge'}
          </Button>
        ) : (
          <p className="text-slate-600">Pour corriger le n° de bon de prise en charge, adressez-vous au directeur financier.</p>
        )}
      </div>
    )
  }

  const empty = value.trim() === ''
  return (
    <form onSubmit={submit} className="space-y-2 rounded-sm border border-slate-200 p-3 text-sm print:hidden">
      <TextField
        label="N° de bon de prise en charge"
        value={value}
        maxLength={50}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
      />
      {current !== null && empty && (
        <p className="text-slate-700">Laisser vide efface le n° déjà noté.</p>
      )}
      {save.isError && <p role="alert" className="text-red-800">{save.error.message}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={save.isPending || (current === null && empty)}>
          {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setEditing(false)} disabled={save.isPending}>
          Annuler
        </Button>
      </div>
    </form>
  )
}
