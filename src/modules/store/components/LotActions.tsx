import { useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useRecordExit, useSetLotBlocked } from '../hooks/useStore'
import type { ExitType, Lot } from '../types'

/** Perte, casse ou péremption : ce qui quitte le magasin sans être remis à personne. */
function ExitForm({ lot, onDone }: { lot: Lot; onDone: () => void }) {
  const record = useRecordExit()
  const expired = lot.expiry_date !== null && lot.expiry_date < todayIso()
  const [type, setType] = useState<ExitType | ''>(expired ? 'EXPIRY' : '')
  const [quantity, setQuantity] = useState(expired ? String(lot.quantity_available) : '')
  const [reason, setReason] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState<string | null>(null)
  const busy = record.isPending
  const message = error ?? record.error?.message
  return (
    <form noValidate aria-label="Noter une perte, une casse ou une péremption" className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const n = parseWhole(quantity)
      const problem = !type ? 'Choisissez ce qui s’est passé.'
        : !n || n > lot.quantity_available ? `Quantité : de 1 à ${lot.quantity_available}.`
          : type !== 'EXPIRY' && !reason.trim() ? 'Expliquez ce qui s’est passé.' : null
      setError(problem)
      if (!problem && type && n) record.mutate({ lotId: lot.id, type, quantity: n, reason, requestId }, { onSuccess: onDone, onError: (e) => { if (e instanceof ServiceError && e.code !== null) setRequestId(crypto.randomUUID()) } })
    }}>
      <p className="text-sm">Cette quantité sort définitivement du stock.</p>
      <div className="grid gap-3 sm:grid-cols-4">
        <SelectField label="Ce qui s’est passé" value={type} disabled={busy} placeholder="— choisir —"
          options={[{ value: 'LOSS', label: 'Perte' }, { value: 'DAMAGE', label: 'Casse' }, ...(expired ? [{ value: 'EXPIRY', label: 'Péremption' }] : [])]}
          onChange={(e) => setType(e.target.value as ExitType | '')} />
        <TextField label="Quantité" inputMode="numeric" value={quantity} disabled={busy} onChange={(e) => setQuantity(numberInput(e.target.value))} />
        <TextField label={type === 'EXPIRY' ? 'Précision (facult.)' : 'Explication'} className="sm:col-span-2" value={reason} maxLength={300} disabled={busy}
          placeholder="ex. carton mouillé" onChange={(e) => setReason(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={busy}>{busy ? 'Envoi…' : 'Sortir du stock'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

export function LotActions({ lot }: { lot: Lot }) {
  const [open, setOpen] = useState<'exit' | 'block' | null>(null)
  const block = useSetLotBlocked()
  const close = () => { setOpen(null); block.reset() }
  const blocked = lot.blocked_at !== null
  if (open === 'exit') return <ExitForm lot={lot} onDone={close} />
  if (open === 'block') {
    return (
      <ReasonForm title="Bloquer ce lot" label="Pourquoi le bloquer" placeholder="ex. rappel du fabricant, doute sur la qualité" submitLabel="Bloquer le lot"
        missing="Indiquez pourquoi ce lot est bloqué." warning="Un lot bloqué ne se remet plus à personne, jusqu’à ce que vous le débloquiez." onDone={close}
        action={{ mutateAsync: (reason) => block.mutateAsync({ lotId: lot.id, blocked: true, reason }), isPending: block.isPending, error: block.error }} />
    )
  }
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setOpen('exit')}>Perte, casse…</Button>
        <Button variant="outline" disabled={block.isPending}
          onClick={() => (blocked ? block.mutate({ lotId: lot.id, blocked: false, reason: '' }) : setOpen('block'))}>
          {blocked ? 'Débloquer' : 'Bloquer…'}
        </Button>
      </div>
      {block.error && <ErrorText>{block.error.message}</ErrorText>}
    </div>
  )
}
