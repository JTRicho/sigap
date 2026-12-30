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
import { useCorrectLot, useRecordExit } from '../hooks/useStore'
import { useReasons } from '../hooks/useStoreSettings'
import type { Counted, Lot, LotStateRow, PlaceRow, StockRow } from '../types'
import { HoldActions } from './HoldActions'
import { MoveForm, PlaceSelect } from './ItemPlaces'
import { PLACE_GONE, placeKey, placeOf } from './locations'
import { EXIT_HINTS, exitReasons, isExit, reasonOption } from './reasons'
import { CountedTotal, UnitSelect } from './UnitSelect'
import { unitIssue } from './units'

/** Ce qui quitte le magasin sans être remis à personne : le motif choisi dit le type de sortie. */
function ExitForm({ row, lot, state, unit, units, places, onDone }: { row: StockRow | undefined; lot: Lot; state: LotStateRow | undefined; unit: string; units: Counted[]; places: PlaceRow[]; onDone: () => void }) {
  const record = useRecordExit()
  const reasons = useReasons()
  const expired = lot.expiry_date !== null && lot.expiry_date < todayIso()
  const choices = exitReasons(reasons.data ?? [], { expired, medical: state?.kind === 'MEDICAL', usable: !state || state.state === 'USABLE' })
  const [picked, setPicked] = useState<string | null>(null)
  // Un lot périmé sort d'abord comme périmé.
  const why = choices.find((r) => (picked === null ? expired && r.movement_type === 'EXPIRY' && r.is_default : r.id === picked))
  const type = why && isExit(why.movement_type) ? why.movement_type : null
  const [from, setFrom] = useState(places[0] ? placeKey(places[0]) : 'none')
  const place = placeOf(places, from)
  const here = place?.quantity ?? 0
  const [quantity, setQuantity] = useState(expired ? String(here) : '')
  const [counted, setCounted] = useState<Counted | null>(null)
  const [reason, setReason] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState<string | null>(null)
  const busy = record.isPending
  // Ce qui est promis aux demandes en cours.
  const taken = (parseWhole(quantity) ?? 0) * (counted?.units ?? 1)
  const short = row && (type === 'INTERNAL_USE' || type === 'OTHER_EXIT') && row.quantity_reserved > 0 && taken > row.quantity_available ? row.quantity_reserved : 0
  const message = error ?? record.error?.message
  return (
    <form noValidate aria-label="Sortir du stock" className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const n = (parseWhole(quantity) ?? 0) * (counted?.units ?? 1)
      const problem = unitIssue(counted, units) ?? (!place ? PLACE_GONE : !type ? 'Choisissez le motif.'
        : !n || n > here ? `Quantité : de 1 à ${formatQty(here, unit)}.`
          : why?.requires_note && !reason.trim() ? 'Expliquez ce qui s’est passé.' : null)
      setError(problem)
      if (!problem && place && type && n) record.mutate({ lotId: lot.id, type, quantity: n, reasonId: why?.id ?? null, reason, requestId, locationId: place.location_id }, { onSuccess: onDone, onError: (e) => { if (e instanceof ServiceError && e.code !== null) setRequestId(crypto.randomUUID()) } })
    }}>
      <p className="text-sm">Cette quantité sort du stock. Une erreur s’annule pendant 7 jours.</p>
      <div className="grid gap-3 sm:grid-cols-4">
        <SelectField label="Motif" className="sm:col-span-2" value={why?.id ?? ''} disabled={busy || !reasons.data} placeholder={reasons.isPending ? 'Chargement…' : '— choisir —'}
          options={choices.map(reasonOption)} onChange={(e) => setPicked(e.target.value)} />
        <UnitSelect units={units} stockUnit={unit} value={counted} disabled={busy} onChange={(u) => { setCounted(u); setQuantity('') }} />
        <TextField label={`Quantité (${counted?.unit ?? unit})`} inputMode="numeric" value={quantity} disabled={busy} onChange={(e) => setQuantity(numberInput(e.target.value))} />
        <TextField label={why && !why.requires_note ? 'Explication (facult.)' : 'Explication'} className="sm:col-span-2" value={reason} maxLength={300} disabled={busy}
          placeholder={type ? EXIT_HINTS[type] : ''} onChange={(e) => setReason(e.target.value)} />
        {(places.length > 1 || !place) && <PlaceSelect label="Pris à" places={places} unit={unit} value={from} disabled={busy} onChange={setFrom} />}
      </div>
      {short > 0 && <p role="status" className="text-sm text-amber-900">Des demandes en cours attendent {formatQty(short, unit)} de cet article : après cette sortie, il n’en restera pas assez pour les servir.</p>}
      {type === 'SUPPLIER_RETURN' && <p className="text-sm text-slate-700">La commande et la facture ne changent pas : prévenez le responsable des achats, pour un avoir ou un remplacement.</p>}
      {why?.description && <p className="text-sm text-slate-700">{why.description}</p>}
      <CountedTotal counted={counted} quantity={quantity} stockUnit={unit} />
      {reasons.isError && <ErrorText>{reasons.error.message}</ErrorText>}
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

export function LotActions({ row, lot, state, unit, units, places, homeId }: { row: StockRow | undefined; lot: Lot; state: LotStateRow | undefined; unit: string; units: Counted[]; places: PlaceRow[]; homeId: string }) {
  const [open, setOpen] = useState<'move' | 'exit' | 'hold' | 'correct' | null>(null)
  const close = () => setOpen(null)
  if (open === 'move') return <MoveForm lot={lot} unit={unit} units={units} places={places} homeId={homeId} onDone={close} />
  if (open === 'exit') return <ExitForm row={row} lot={lot} state={state} unit={unit} units={units} places={places} onDone={close} />
  if (open === 'correct') return <CorrectForm lot={lot} onDone={close} />
  return (
    <div className="flex flex-wrap gap-2">
      {open === null && (
        <>
          <Button variant="outline" disabled={places.length === 0} onClick={() => setOpen('move')}>{places.some((p) => p.location_id === null) ? 'Ranger…' : 'Déplacer…'}</Button>
          <Button variant="outline" disabled={places.length === 0} onClick={() => setOpen('exit')}>Sortir du stock…</Button>
          {lot.batch_number && <Button variant="outline" onClick={() => setOpen('correct')}>Corriger le lot…</Button>}
        </>
      )}
      {state && <HoldActions lot={state} onOpen={(on) => setOpen(on ? 'hold' : null)} />}
    </div>
  )
}
