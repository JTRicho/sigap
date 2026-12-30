import { useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { parseExpiry } from '@/modules/pharmacy/components/pharmacyChecks'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { ReasonForm } from '@/modules/purchasing/components/ReasonForm'
import { useCorrectLot, useRecordExit, useSetLotBlocked } from '../hooks/useStore'
import type { Counted, ExitType, Lot, PlaceRow } from '../types'
import { MoveForm, PlaceSelect } from './ItemPlaces'
import { PLACE_GONE, placeKey, placeOf } from './locations'
import { CountedTotal, UnitSelect } from './UnitSelect'
import { unitIssue } from './units'

/** Perte, casse ou péremption : ce qui quitte le magasin sans être remis à personne. */
function ExitForm({ lot, unit, units, places, onDone }: { lot: Lot; unit: string; units: Counted[]; places: PlaceRow[]; onDone: () => void }) {
  const record = useRecordExit()
  const expired = lot.expiry_date !== null && lot.expiry_date < todayIso()
  const [type, setType] = useState<ExitType | ''>(expired ? 'EXPIRY' : '')
  const [from, setFrom] = useState(places[0] ? placeKey(places[0]) : 'none')
  const place = placeOf(places, from)
  const here = place?.quantity ?? 0
  const [quantity, setQuantity] = useState(expired ? String(here) : '')
  const [counted, setCounted] = useState<Counted | null>(null)
  const [reason, setReason] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState<string | null>(null)
  const busy = record.isPending
  const message = error ?? record.error?.message
  return (
    <form noValidate aria-label="Noter une perte, une casse ou une péremption" className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const n = (parseWhole(quantity) ?? 0) * (counted?.units ?? 1)
      const problem = unitIssue(counted, units) ?? (!place ? PLACE_GONE : !type ? 'Choisissez ce qui s’est passé.'
        : !n || n > here ? `Quantité : de 1 à ${formatQty(here, unit)}.`
          : type !== 'EXPIRY' && !reason.trim() ? 'Expliquez ce qui s’est passé.' : null)
      setError(problem)
      if (!problem && place && type && n) record.mutate({ lotId: lot.id, type, quantity: n, reason, requestId, locationId: place.location_id }, { onSuccess: onDone, onError: (e) => { if (e instanceof ServiceError && e.code !== null) setRequestId(crypto.randomUUID()) } })
    }}>
      <p className="text-sm">Cette quantité sort définitivement du stock.</p>
      <div className="grid gap-3 sm:grid-cols-4">
        <SelectField label="Ce qui s’est passé" value={type} disabled={busy} placeholder="— choisir —"
          options={[{ value: 'LOSS', label: 'Perte' }, { value: 'DAMAGE', label: 'Casse' }, ...(expired ? [{ value: 'EXPIRY', label: 'Péremption' }] : [])]}
          onChange={(e) => setType(e.target.value as ExitType | '')} />
        <UnitSelect units={units} stockUnit={unit} value={counted} disabled={busy} onChange={(u) => { setCounted(u); setQuantity('') }} />
        <TextField label={`Quantité (${counted?.unit ?? unit})`} inputMode="numeric" value={quantity} disabled={busy} onChange={(e) => setQuantity(numberInput(e.target.value))} />
        <TextField label={type === 'EXPIRY' ? 'Précision (facult.)' : 'Explication'} className="sm:col-span-2" value={reason} maxLength={300} disabled={busy}
          placeholder="ex. carton mouillé" onChange={(e) => setReason(e.target.value)} />
        {(places.length > 1 || !place) && <PlaceSelect label="Pris à" places={places} unit={unit} value={from} disabled={busy} onChange={setFrom} />}
      </div>
      <CountedTotal counted={counted} quantity={quantity} stockUnit={unit} />
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={busy}>{busy ? 'Envoi…' : 'Sortir du stock'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

/** Numéro ou péremption mal recopiés à l'entrée. */
function CorrectForm({ lot, onDone }: { lot: Lot; onDone: () => void }) {
  const correct = useCorrectLot()
  const [batch, setBatch] = useState(lot.batch_number ?? '')
  const [expiry, setExpiry] = useState(formatDate(lot.expiry_date))
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = correct.isPending
  const message = error ?? correct.error?.message
  return (
    <form noValidate aria-label="Corriger le lot" className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = !batch.trim() ? 'Indiquez le numéro de lot écrit sur la boîte.'
        : !parseExpiry(expiry) ? 'Indiquez la péremption, par exemple 03/2028.' : !reason.trim() ? 'Indiquez pourquoi ce lot est corrigé.' : null
      setError(problem)
      if (!problem) correct.mutate({ lotId: lot.id, batchNumber: batch, expiryDate: expiry, reason }, { onSuccess: onDone })
    }}>
      <p className="text-sm">Recopiez ce qui est écrit sur la boîte. Une date corrigée vaut pour toutes les entrées de ce numéro ; un numéro corrigé, pour cette entrée seulement.</p>
      <div className="grid gap-3 sm:grid-cols-4">
        <TextField label="N° de lot" value={batch} maxLength={50} disabled={busy} onChange={(e) => setBatch(e.target.value)} />
        <TextField label="Péremption" value={expiry} maxLength={10} disabled={busy} onChange={(e) => setExpiry(e.target.value)} />
        <TextField label="Motif" className="sm:col-span-2" value={reason} maxLength={300} disabled={busy} placeholder="ex. date mal lue" onChange={(e) => setReason(e.target.value)} />
      </div>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="dark" disabled={busy}>{busy ? 'Envoi…' : 'Corriger le lot'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

export function LotActions({ lot, unit, units, places, primaryCode }: { lot: Lot; unit: string; units: Counted[]; places: PlaceRow[]; primaryCode: string | null }) {
  const [open, setOpen] = useState<'move' | 'exit' | 'block' | 'correct' | null>(null)
  const block = useSetLotBlocked()
  const close = () => { setOpen(null); block.reset() }
  const blocked = lot.blocked_at !== null
  if (open === 'move') return <MoveForm lot={lot} unit={unit} units={units} places={places} primaryCode={primaryCode} onDone={close} />
  if (open === 'exit') return <ExitForm lot={lot} unit={unit} units={units} places={places} onDone={close} />
  if (open === 'correct') return <CorrectForm lot={lot} onDone={close} />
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
        <Button variant="outline" disabled={places.length === 0} onClick={() => setOpen('move')}>{places.some((p) => p.location_id === null) ? 'Ranger…' : 'Déplacer…'}</Button>
        <Button variant="outline" disabled={places.length === 0} onClick={() => setOpen('exit')}>Perte, casse…</Button>
        {lot.batch_number && <Button variant="outline" onClick={() => setOpen('correct')}>Corriger le lot…</Button>}
        <Button variant="outline" disabled={block.isPending}
          onClick={() => (blocked ? block.mutate({ lotId: lot.id, blocked: false, reason: '' }) : setOpen('block'))}>
          {blocked ? 'Débloquer' : 'Bloquer…'}
        </Button>
      </div>
      {block.error && <ErrorText>{block.error.message}</ErrorText>}
    </div>
  )
}
