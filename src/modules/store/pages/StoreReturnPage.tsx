import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ServiceError } from '@/core/data/serviceError'
import { useAuth } from '@/core/auth/useAuth'
import { formatDate, formatFullDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { Dialog } from '@/core/ui/Dialog'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { Loaded } from '@/modules/accounting/components/Parts'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { fold, numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { LocationField } from '../components/LocationField'
import { StorePage } from '../components/Parts'
import { CountedTotal, UnitSelect } from '../components/UnitSelect'
import { countable, unitIssue } from '../components/units'
import { reasonsOf } from '../components/reasons'
import { Paged } from '../components/SettingsParts'
import { LOT_STATES } from '../components/storeDisplay'
import { useReceivers, useRecordReturn, useReturnable, useStock } from '../hooks/useStore'
import { useLocations, useReasons } from '../hooks/useStoreSettings'
import type { Counted, ReturnableRow } from '../types'

const left = (r: ReturnableRow) => r.quantity - r.quantity_returned

function ReturnForm({ row: r, facilityId, lastPerson, onDone }: { row: ReturnableRow; facilityId: string; lastPerson: string; onDone: (person?: string) => void }) {
  const { user } = useAuth()
  const record = useRecordReturn()
  const receivers = useReceivers(facilityId, true)
  const locations = useLocations(facilityId)
  const reasons = useReasons()
  const choices = reasonsOf(reasons.data ?? [], 'RETURN')
  const people = (receivers.data ?? []).filter((p) => p.user_id !== user?.userId)
  const [picked, setPicked] = useState('')
  const why = choices.find((x) => x.id === picked) ?? choices.find((x) => x.is_default)
  const units = countable(useStock(facilityId).data?.find((s) => s.item_id === r.item_id)?.units)
  const [counted, setCounted] = useState<Counted | null>(null)
  const [quantity, setQuantity] = useState('')
  // La personne du retour précédent, sinon celle qui avait reçu les articles.
  const usual = [lastPerson, r.received_by].find((id) => people.some((p) => p.user_id === id)) ?? ''
  const [by, setBy] = useState<string | null>(null)
  const person = by ?? usual
  // Un autre que le demandeur ou le receveur : la base demande pourquoi.
  const stranger = person !== '' && person !== r.received_by && person !== r.requested_by
  const explain = stranger || !!why?.requires_note
  const [place, setPlace] = useState<string | null>(null)
  const open = (locations.data ?? []).filter((l) => l.is_active)
  const placeId = place ?? (open.some((l) => l.id === r.location_id) ? r.location_id ?? '' : '')
  const [intact, setIntact] = useState(false)
  const [note, setNote] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState<string | null>(null)
  const busy = record.isPending
  const failed = receivers.error ?? locations.error ?? reasons.error
  const message = error ?? record.error?.message ?? failed?.message
  return (
    <form noValidate aria-label={`Retour de ${r.item_name}`} className="space-y-3" onSubmit={(e) => {
      e.preventDefault()
      if (busy) return
      const n = (parseWhole(quantity) ?? 0) * (counted?.units ?? 1)
      const problem = unitIssue(counted, units) ?? (n < 1 || n > left(r) ? `Quantité : de 1 à ${formatQty(left(r), r.unit_label)}.`
        : !person ? 'Indiquez la personne du service qui rapporte les articles.'
          : explain && !note.trim() ? (stranger ? 'Cette personne n’a ni demandé ni reçu ces articles : expliquez pourquoi elle les rapporte.' : 'Expliquez ce retour.')
            : !intact ? 'Vérifiez l’état des articles, puis cochez la case.' : null)
      setError(problem)
      if (!problem) {
        record.mutate({ movementId: r.movement_id, quantity: n, returnedBy: person, reasonId: why?.id ?? null, note, locationId: placeId || null, requestId },
          { onSuccess: () => onDone(person), onError: (err) => { if (err instanceof ServiceError && err.code !== null) setRequestId(crypto.randomUUID()) } })
      }
    }}>
      <p className="text-sm">{r.service_name}, remise {r.handover_number} : {formatQty(r.quantity, r.unit_label)}{r.quantity_returned > 0 && `, déjà rendu : ${formatQty(r.quantity_returned, r.unit_label)}`}{r.batch_number && `, lot ${r.batch_number}`}.</p>
      {r.lot_state !== 'USABLE' && <p className="text-sm text-amber-900">Ce lot est « {LOT_STATES[r.lot_state].label.toLowerCase()} » : il revient au magasin, mais ne pourra pas être remis {r.lot_state === 'QUARANTINE' || r.lot_state === 'BLOCKED' ? 'tant qu’il est dans cet état' : 'de nouveau'}.</p>}
      <UnitSelect units={units} stockUnit={r.unit_label} value={counted} disabled={busy} onChange={(u) => { setCounted(u); setQuantity('') }} />
      <TextField label={`Quantité rendue (${counted?.unit ?? r.unit_label})`} data-autofocus="" inputMode="numeric" value={quantity} disabled={busy} onChange={(e) => setQuantity(numberInput(e.target.value))} />
      <CountedTotal counted={counted} quantity={quantity} stockUnit={r.unit_label} />
      <SelectField label="Rapporté par" value={person} disabled={busy || !receivers.data} placeholder={receivers.isPending ? 'Chargement…' : '— choisir —'}
        options={people.map((p) => ({ value: p.user_id, label: p.display_name }))} onChange={(e) => setBy(e.target.value)} />
      <LocationField label="Rangé à" locations={locations.data} value={placeId} disabled={busy} placeholder="à ranger plus tard" onChange={setPlace} />
      {choices.length > 1 && <SelectField label="Motif" value={why?.id ?? ''} disabled={busy} placeholder={null} options={choices.map((x) => ({ value: x.id, label: x.name }))} onChange={(e) => setPicked(e.target.value)} />}
      <TextField label={explain ? 'Explication' : 'Explication (facult.)'} value={note} maxLength={300} disabled={busy} placeholder="ex. commandé en trop" onChange={(e) => setNote(e.target.value)} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={intact} disabled={busy} onChange={(e) => setIntact(e.target.checked)} />Les articles sont intacts et jamais ouverts. Un article ouvert ou abîmé ne revient pas en stock.</label>
      {message && <ErrorText>{message}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Remettre en stock'}</Button>
        {!busy && <Button variant="outline" onClick={() => onDone()}>Revenir</Button>}
      </div>
    </form>
  )
}

function ReturnList({ rows, facilityId }: { rows: ReturnableRow[]; facilityId: string }) {
  const [params] = useSearchParams()
  const [search, setSearch] = useState(params.get('remise') ?? '')
  const [service, setService] = useState('')
  const [page, setPage] = useState(0)
  const [row, setRow] = useState<ReturnableRow | null>(null)
  const [lastPerson, setLastPerson] = useState('')
  const q = fold(search.trim())
  const shown = rows.filter((r) => (!service || r.service_id === service) && (!q || fold(`${r.item_name} ${r.batch_number ?? ''} ${r.handover_number} ${r.received_by_name ?? ''}`).includes(q)))
  const services = [...new Map(rows.map((r) => [r.service_id, r.service_name]))].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'fr'))
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <SelectField label="Service" className="w-64" value={service} placeholder="Tous" options={services} onChange={(e) => { setService(e.target.value); setPage(0) }} />
        <TextField label="Rechercher" type="search" className="w-72" value={search} placeholder="article, lot ou n° de remise" onChange={(e) => { setSearch(e.target.value); setPage(0) }} />
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-600">{rows.length === 0 ? 'Aucun article remis à un service depuis un an ne peut encore revenir.' : 'Aucune remise ne correspond.'}</p> : (
        <Paged all={shown} page={page} onPage={setPage}>{(lines) => (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600"><tr>
              {['Article', 'Service', 'Remise', 'Remis', 'Peut revenir'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}<th className="py-1"><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((r) => (
                <tr key={r.movement_id} className="align-top">
                  <td className="py-2 pr-3"><span className="font-medium">{r.item_name}</span> {r.lot_state !== 'USABLE' && <Badge tone={LOT_STATES[r.lot_state].tone}>{LOT_STATES[r.lot_state].label}</Badge>}
                    {r.batch_number && <div className="text-xs text-slate-600">lot {r.batch_number}{r.expiry_date && `, périme le ${formatDate(r.expiry_date)}`}</div>}</td>
                  <td className="py-2 pr-3">{r.service_name}</td>
                  <td className="py-2 pr-3"><Link className="text-(--mod) underline" to={`/magasin/demandes/${r.request_id}`}>{r.handover_number}</Link><div className="text-xs text-slate-600">{formatFullDayTime(r.handed_at)}{r.received_by_name && `, à ${r.received_by_name}`}</div></td>
                  <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{formatQty(r.quantity, r.unit_label)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap tabular-nums">{formatQty(left(r), r.unit_label)}</td>
                  <td className="py-2 text-right"><Button variant="outline" aria-label={`Noter le retour de ${r.item_name}, ${r.handover_number}`} onClick={() => setRow(r)}>Noter le retour…</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}</Paged>
      )}
      {row && <Dialog color="store" title={`Retour : ${row.item_name}`} onClose={() => setRow(null)}><ReturnForm row={row} facilityId={facilityId} lastPerson={lastPerson} onDone={(person) => { if (person) setLastPerson(person); setRow(null) }} /></Dialog>}
    </>
  )
}

/** Un service rapporte des articles qu'il n'a pas utilisés : ils reviennent dans leur lot d'origine. */
export function StoreReturnPage() {
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const list = useReturnable(facilityId)
  return (
    <StorePage title="retour d’un service">
      <div className="space-y-4">
        <p className="max-w-4xl text-sm text-slate-700">Retrouvez la remise d’où viennent les articles. Ils reviennent en stock dans leur lot d’origine, et la remise garde la trace de ce qui a été rendu.</p>
        <Loaded query={list}>{(rows) => <ReturnList rows={rows} facilityId={facilityId} />}</Loaded>
        <p><Link className="text-sm underline" to="/magasin/mouvements">← Tous les mouvements</Link></p>
      </div>
    </StorePage>
  )
}
