import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useLinkRequestItem } from '../hooks/useStore'
import type { AvailabilityRow, StoreRequestItemRow } from '../types'

/** Un article demandé en toutes lettres a maintenant sa fiche : la ligne peut alors être servie. */
export function LinkItemForm({ item, choices, onDone }: { item: StoreRequestItemRow; choices: AvailabilityRow[]; onDone: () => void }) {
  const link = useLinkRequestItem()
  const inFlight = useRef(false)
  const [itemId, setItemId] = useState('')
  const [quantity, setQuantity] = useState(String(item.quantity_requested))
  const [error, setError] = useState<string | null>(null)
  const unit = choices.find((c) => c.item_id === itemId)?.unit_label
  const busy = link.isPending
  const message = error ?? link.error?.message
  return (
    <form noValidate aria-label={`Rattacher « ${item.description} » au magasin`} className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (inFlight.current) return
      const n = parseWhole(quantity)
      const problem = !itemId ? 'Choisissez la fiche de l’article.' : !n || n > 100_000 ? 'Indiquez la quantité.' : null
      setError(problem)
      if (problem || !n) return
      inFlight.current = true
      link.mutateAsync({ requestItemId: item.id, itemId, quantity: n }).then(onDone, () => { inFlight.current = false })
    }}>
      <p className="text-sm">
        « {item.description} » : choisissez sa fiche au magasin. Elle n’existe pas encore ? <Link className="underline" to="/magasin/articles/nouveau">Créez-la</Link>, puis revenez ici.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="Fiche de l’article" className="sm:col-span-2" value={itemId} disabled={busy} placeholder="— choisir —"
          options={choices.map((c) => ({ value: c.item_id, label: c.name }))} onChange={(e) => setItemId(e.target.value)} />
        <TextField label={`Quantité demandée${unit ? ` (${unit})` : ''}`} inputMode="numeric" value={quantity} disabled={busy} onChange={(e) => setQuantity(numberInput(e.target.value))} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={busy}>{busy ? 'Envoi…' : 'Rattacher'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}
