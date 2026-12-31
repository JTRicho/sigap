import { useState } from 'react'
import { ServiceError } from '@/core/data/serviceError'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { useItemPlan, useLocations, useMoveLot, useReasons, useSavePlan } from '../hooks/useStoreSettings'
import type { Counted, LocationRow, Lot, PlaceRow, PlannedPlace } from '../types'
import { LocationField } from './LocationField'
import { CountedTotal, UnitSelect } from './UnitSelect'
import { unitIssue } from './units'
import { locationLabel, PLACE_GONE, placeKey, placeOf, rootOf } from './locations'
import { reasonsOf } from './reasons'

const MAX_PLACES = 10

function PlanForm({ itemId, facilityId, plan, locations, onDone }: { itemId: string; facilityId: string; plan: PlannedPlace[]; locations: LocationRow[]; onDone: () => void }) {
  const save = useSavePlan()
  // Un emplacement désactivé depuis ne se garde pas.
  const usable = plan.filter((p) => locations.some((l) => l.id === p.location_id && l.is_active))
  const [primary, setPrimary] = useState(usable.find((p) => p.is_primary)?.location_id ?? '')
  const [others, setOthers] = useState(() => usable.filter((p) => !p.is_primary).map((p) => p.location_id))
  const [error, setError] = useState<string | null>(null)
  const busy = save.isPending
  const message = error ?? save.error?.message
  return (
    <form noValidate aria-label="Emplacements de l’article" className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const problem = !primary && others.length > 0 ? 'Choisissez l’emplacement principal.' : null
      setError(problem)
      if (!problem) save.mutate({ facilityId, itemId, locationIds: primary ? [primary, ...others] : [] }, { onSuccess: onDone })
    }}>
      <p className="text-sm">L’emplacement principal est proposé à chaque entrée. À la sortie, le lot qui périme le premier part d’abord ; s’il est à plusieurs endroits, on commence par l’emplacement principal. Changer ces emplacements ne déplace pas le stock déjà rangé.</p>
      {usable.length < plan.length && <p className="text-sm text-amber-900">Un emplacement désactivé depuis a été retiré de cette liste. Il ne sera plus prévu pour cet article quand vous enregistrerez.</p>}
      <LocationField label="Emplacement principal" locations={locations} value={primary} disabled={busy} placeholder="aucun"
        onChange={(id) => { setPrimary(id); setOthers((all) => all.filter((x) => x !== id)) }} />
      {others.length > 0 && (
        <ul className="space-y-1 text-sm">
          {others.map((id) => {
            const l = locations.find((x) => x.id === id)
            return (
              <li key={id} className="flex items-center gap-2">Aussi : {l ? locationLabel(l) : '—'}
                <button type="button" disabled={busy} className="text-xs text-(--mod) underline" onClick={() => setOthers((all) => all.filter((x) => x !== id))}>Retirer</button>
              </li>
            )
          })}
        </ul>
      )}
      {primary && others.length + 1 < MAX_PLACES && (
        <LocationField label="Ajouter un autre emplacement (facult.)" locations={locations} value="" exclude={[primary, ...others]} disabled={busy} placeholder="— choisir —"
          onChange={(id) => id && setOthers((all) => [...all, id])} />
      )}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}

/** Emplacements prévus d'un article, et leur réglage. */
export function ItemPlan({ itemId, facilityId, canEdit }: { itemId: string; facilityId: string; canEdit: boolean }) {
  const plan = useItemPlan(facilityId, itemId)
  const locations = useLocations(facilityId)
  const [editing, setEditing] = useState(false)
  const failed = plan.error ?? locations.error
  return (
    <section aria-labelledby="emplacements" className="space-y-2">
      <h2 id="emplacements" className="font-semibold text-(--mod)">Emplacements prévus</h2>
      {failed ? <ErrorText>{failed.message}</ErrorText> : !plan.data || !locations.data ? <p className="text-sm text-slate-600">Chargement…</p>
        : editing ? <PlanForm itemId={itemId} facilityId={facilityId} plan={plan.data} locations={locations.data} onDone={() => setEditing(false)} /> : (
          <>
            {plan.data.length === 0 ? <p className="text-sm text-slate-600">Aucun pour l’instant.</p> : (
              <ul className="space-y-1 text-sm">
                {plan.data.map((p) => {
                  const l = locations.data.find((x) => x.id === p.location_id)
                  return <li key={p.location_id}>{l ? locationLabel(l) : '—'} {p.is_primary && <Badge tone="green">Principal</Badge>} {l && !l.is_active && <Badge tone="slate">Désactivé</Badge>}</li>
                })}
              </ul>
            )}
            {canEdit && <Button variant="outline" icon="edit" onClick={() => setEditing(true)}>Choisir les emplacements</Button>}
          </>
        )}
    </section>
  )
}

const placeName = (p: PlaceRow, unit: string) => `${p.location_code ?? 'à ranger'} (${formatQty(p.quantity, unit)})`

/** « Pris à » : choix utile seulement quand le lot est à plusieurs endroits. */
export function PlaceSelect({ label, places, unit, value, disabled, onChange }: { label: string; places: PlaceRow[]; unit: string; value: string; disabled?: boolean; onChange: (key: string) => void }) {
  return <SelectField label={label} value={value} disabled={disabled} placeholder={placeOf(places, value) ? null : '— choisir —'} options={places.map((p) => ({ value: placeKey(p), label: placeName(p, unit) }))} onChange={(e) => onChange(e.target.value)} />
}

/** Ranger un lot, ou le déplacer dans le magasin : son total ne change pas. */
export function MoveForm({ lot, unit, units, places, homeId, onDone }: { lot: Lot; unit: string; units: Counted[]; places: PlaceRow[]; homeId: string; onDone: () => void }) {
  const locations = useLocations(lot.facility_id)
  const move = useMoveLot()
  const reasons = useReasons()
  const [picked, setPicked] = useState('')
  const [fromKey, setFromKey] = useState(() => (places.some((p) => p.location_id === null) ? 'none' : places[0] ? placeKey(places[0]) : 'none'))
  const from = placeOf(places, fromKey)
  const [to, setTo] = useState<string | null>(null)
  const [quantity, setQuantity] = useState<string | null>(null)
  const [counted, setCounted] = useState<Counted | null>(null)
  const [reason, setReason] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState<string | null>(null)
  // Tant que rien n'est choisi : l'emplacement prévu, et toute la quantité.
  const toId = to ?? (homeId === from?.location_id ? '' : homeId)
  const amount = quantity ?? String(from?.quantity ?? '')
  const busy = move.isPending
  // Ranger, déplacer, ou changer de magasin : chacun a ses motifs.
  const type = !from?.location_id ? 'PUT_AWAY' : toId && rootOf(locations.data ?? [], toId) !== rootOf(locations.data ?? [], from.location_id) ? 'STORE_TRANSFER' : 'MOVE'
  const choices = reasonsOf(reasons.data ?? [], type)
  const why = choices.find((r) => r.id === picked) ?? choices.find((r) => r.is_default)
  const message = error ?? move.error?.message
  return (
    <form noValidate aria-label="Ranger ou déplacer" className="max-w-3xl space-y-3 rounded-sm border border-slate-300 p-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      if (!from) return setError(PLACE_GONE)
      const n = (parseWhole(amount) ?? 0) * (counted?.units ?? 1)
      const problem = unitIssue(counted, units) ?? (!toId ? 'Choisissez où ranger ce lot.' : !n || n > from.quantity ? `Quantité : de 1 à ${formatQty(from.quantity, unit)}.` : why?.requires_note && !reason.trim() ? 'Expliquez ce déplacement.' : null)
      setError(problem)
      if (!problem && n) {
        move.mutate({ lotId: lot.id, fromId: from.location_id, toId, quantity: n, reasonId: why?.id ?? null, reason, requestId },
          { onSuccess: onDone, onError: (err) => { if (err instanceof ServiceError && err.code !== null) setRequestId(crypto.randomUUID()) } })
      }
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <PlaceSelect label="D’où" places={places} unit={unit} value={fromKey} disabled={busy} onChange={(key) => { setFromKey(key); setQuantity(null); setCounted(null) }} />
        <UnitSelect units={units} stockUnit={unit} value={counted} disabled={busy} onChange={(u) => { setCounted(u); setQuantity(u ? '' : null) }} />
        <TextField label={`Quantité (${counted?.unit ?? unit})`} inputMode="numeric" value={amount} disabled={busy} onChange={(e) => setQuantity(numberInput(e.target.value))} />
        <LocationField label="Vers" className="sm:col-span-2" locations={locations.data} value={toId} exclude={from?.location_id ? [from.location_id] : []} disabled={busy} placeholder="— choisir —" onChange={setTo} />
        {choices.length > 1 && <SelectField label="Motif" className="sm:col-span-2" value={why?.id ?? ''} disabled={busy} placeholder={null} options={choices.map((r) => ({ value: r.id, label: r.name }))} onChange={(e) => setPicked(e.target.value)} />}
        <TextField label={why?.requires_note ? 'Explication' : 'Remarque (facult.)'} className="sm:col-span-2" value={reason} maxLength={300} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      </div>
      <CountedTotal counted={counted} quantity={amount} stockUnit={unit} />
      {type === 'STORE_TRANSFER' && <p className="text-sm text-slate-700">Vers un autre magasin : {why?.name ?? 'transfert entre magasins'}.</p>}
      {locations.isError && <ErrorText>{locations.error.message}</ErrorText>}
      {reasons.isError && <ErrorText>{reasons.error.message}</ErrorText>}
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : from?.location_id ? 'Déplacer' : 'Ranger'}</Button>
        {!busy && <Button variant="outline" onClick={onDone}>Revenir</Button>}
      </div>
    </form>
  )
}
