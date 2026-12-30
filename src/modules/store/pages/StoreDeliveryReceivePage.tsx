import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { parseExpiry } from '@/modules/pharmacy/components/pharmacyChecks'
import { formatQty, pluralUnit } from '@/modules/pharmacy/components/pharmacyDisplay'
import { CategoryBadge, ErrorText } from '@/modules/purchasing/components/Parts'
import { numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { LocationField } from '../components/LocationField'
import { primaryPlace } from '../components/locations'
import { StorePage } from '../components/Parts'
import { deliveryLineIssue, deliveryUnits, unitsText, type DeliveryLineDraft } from '../components/storeChecks'
import { useDeliveries, useReceiveDelivery, useStock } from '../hooks/useStore'
import { useLocations } from '../hooks/useStoreSettings'
import type { DeliveryItem, LocationRow, StoreDelivery } from '../types'

let counter = 0
function newLine(item: DeliveryItem): DeliveryLineDraft {
  counter += 1
  // Boîte entamée : ce qui reste ne se compte plus qu'en unités de stock.
  return { key: `v${counter}`, orderItemId: item.order_item_id, batchNumber: '', expiry: '', quantity: '', inPacks: !item.packaging_changed && item.units_left % item.units_per_unit === 0, rejected: '', rejectReason: '' }
}

/** Noter ce que le livreur apporte au magasin pour une commande signée. */
export function StoreDeliveryReceivePage() {
  const { orderId = '' } = useParams()
  return <Opening key={orderId} orderId={orderId} />
}

function Opening({ orderId }: { orderId: string }) {
  const { user } = useAuth()
  const list = useDeliveries(user?.facilityId ?? '')
  // La saisie part d'une relecture, et reste à l'écran ensuite.
  const [opened, setOpened] = useState<StoreDelivery | null>(null)
  const found = list.isFetchedAfterMount && list.isSuccess && !list.isFetching ? list.data.find((d) => d.order_id === orderId) : undefined
  if (!opened && found) setOpened(found)
  if (opened?.can_receive) return <ReceiveForm delivery={opened} />
  return (
    <StorePage title="noter une livraison">
      {list.isFetching && !opened ? <p className="text-slate-600">Chargement…</p>
        : list.isError ? <ErrorText>{list.error.message}</ErrorText>
          : <ErrorText>{opened ? 'La personne qui a préparé la commande ou indiqué ses prix ne note pas la livraison.' : 'Cette commande n’attend pas de livraison.'}</ErrorText>}
      <p className="mt-3"><Link className="text-sm underline" to="/magasin/livraisons">← Toutes les livraisons attendues</Link></p>
    </StorePage>
  )
}

function LineFields({ line, item, health, locations, placeId, onChange }: { line: DeliveryLineDraft; item: DeliveryItem; health: boolean; locations: LocationRow[] | undefined; placeId: string; onChange: (patch: Partial<DeliveryLineDraft>) => void }) {
  const stocked = !!item.store_item_id
  const unit = line.inPacks ? item.unit_label : (item.stock_unit ?? 'unité')
  const units = deliveryUnits(line, item)
  return (
    <fieldset aria-label={item.description} className="space-y-2">
      <legend className="text-sm font-semibold text-slate-800">{item.description}</legend>
      <p className="text-xs text-slate-600">
        Attendu : <strong>{unitsText(item.units_left, item)}</strong>{item.units_received > 0 && ` (commandé : ${formatQty(item.quantity_ordered, item.unit_label)}, déjà reçu : ${unitsText(item.units_received, item)})`}.
        {item.packaging_changed && ` Le conditionnement a changé depuis la commande : comptez en ${pluralUnit(item.stock_unit ?? 'unité', 2)}.`}
        {!stocked && ' Pas tenu en stock : comptez seulement, puis remettez-le au service qui l’a demandé.'}
      </p>
      <div className="grid items-end gap-3 sm:grid-cols-6">
        {stocked && item.units_per_unit > 1 && !item.packaging_changed && (
          <SelectField label="Compté en" className="sm:col-span-2" value={line.inPacks ? 'packs' : 'units'} placeholder={null}
            options={[
              { value: 'packs', label: `${pluralUnit(item.unit_label, 2)} (${formatQty(item.units_per_unit, item.stock_unit)})` },
              { value: 'units', label: pluralUnit(item.stock_unit ?? 'unité', 2) },
            ]}
            // Un nombre de boîtes ne devient pas un nombre d'unités : il se retape.
            onChange={(e) => onChange({ inPacks: e.target.value === 'packs', quantity: '' })} />
        )}
        <TextField label={`Reçu en bon état (${pluralUnit(unit, 2)})`} data-first="" className="sm:col-span-2" inputMode="numeric" value={line.quantity} onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
        <TextField label={`Refusé et rendu (${pluralUnit(item.unit_label, 2)})`} className="sm:col-span-2" inputMode="numeric" value={line.rejected} onChange={(e) => onChange({ rejected: numberInput(e.target.value) })} />
        {(parseWhole(line.rejected) ?? 0) > 0 && (
          <TextField label="Pourquoi refusé" className="sm:col-span-6" value={line.rejectReason} maxLength={300} placeholder="ex. cartons mouillés" onChange={(e) => onChange({ rejectReason: e.target.value })} />
        )}
        {stocked && health && <TextField label="N° de lot" className="sm:col-span-3" value={line.batchNumber} maxLength={50} onChange={(e) => onChange({ batchNumber: e.target.value })} />}
        {stocked && (
          <TextField label={health ? 'Péremption' : 'Péremption (facult.)'} className="sm:col-span-3" value={line.expiry} maxLength={10} placeholder="ex. 03/2028" onChange={(e) => onChange({ expiry: e.target.value })} />
        )}
        {stocked && <LocationField label="Rangé à" className="sm:col-span-6" locations={locations} value={placeId} placeholder="à ranger plus tard" onChange={(id) => onChange({ locationId: id })} />}
      </div>
      {stocked && line.inPacks && item.units_per_unit > 1 && !!units && <p className="text-xs text-slate-600">Entre en stock : <strong>{formatQty(units, item.stock_unit)}</strong></p>}
    </fieldset>
  )
}

function ReceiveForm({ delivery }: { delivery: StoreDelivery }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const facilityId = user?.facilityId ?? ''
  const receive = useReceiveDelivery()
  const today = todayIso()
  const inFlight = useRef(false)
  const items = delivery.items.filter((i) => i.units_left > 0)
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID())
  const [invoice, setInvoice] = useState('')
  const [note, setNote] = useState('')
  const [receivedOn, setReceivedOn] = useState(today)
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<DeliveryLineDraft[]>(() => items.map(newLine))
  const [error, setError] = useState<string | null>(null)
  const stock = useStock(facilityId)
  const locations = useLocations(facilityId)
  const busy = receive.isPending
  const itemOf = (l: DeliveryLineDraft) => items.find((i) => i.order_item_id === l.orderItemId) as DeliveryItem
  const placeOf = (l: DeliveryLineDraft) => l.locationId ?? primaryPlace(itemOf(l).store_item_id, stock.data, locations.data)
  const issueOf = (l: DeliveryLineDraft, all: DeliveryLineDraft[]) => deliveryLineIssue(l, all, itemOf(l), delivery.health, today)
  const uncounted = lines.filter((l) => !l.quantity.trim() && !l.rejected.trim())
  const unsure = !error && receive.error instanceof ServiceError && receive.error.code === null
  // Sans la liste des emplacements, tout entrerait « à ranger » sans le dire.
  const loading = stock.isPending || locations.isPending
  const message = error ?? receive.error?.message ?? (stock.isLoadingError ? stock.error.message : locations.isLoadingError ? locations.error.message : undefined)
  // Envoi peut-être passé : on ne corrige plus, on renvoie la même saisie (la base reconnaît un double envoi).
  const locked = busy || unsure

  function edited() {
    setError(null)
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (receive.error instanceof ServiceError && receive.error.code !== null) {
      receive.reset()
      setSubmissionId(crypto.randomUUID())
    }
  }

  function summary(l: DeliveryLineDraft) {
    const item = itemOf(l)
    const units = deliveryUnits(l, item) ?? 0
    const rejected = parseWhole(l.rejected) ?? 0
    return {
      title: item.description,
      details: units === 0 && rejected === 0 ? 'rien de livré' : [
        !!units && `${formatQty(parseWhole(l.quantity) ?? 0, l.inPacks ? item.unit_label : item.stock_unit)}`,
        !!units && l.inPacks && item.units_per_unit > 1 && `soit ${formatQty(units, item.stock_unit)}`,
        !!units && l.batchNumber.trim() && `lot ${l.batchNumber.trim()}`, !!units && l.expiry.trim() && `périme ${l.expiry.trim()}`,
        !!units && !!item.store_item_id && locations.data?.find((x) => x.id === placeOf(l))?.full_code,
        rejected > 0 && `refusé : ${formatQty(rejected, item.unit_label)}`,
      ].filter(Boolean).join(', '),
      missing: issueOf(l, lines) ?? undefined,
    }
  }

  function send() {
    if (inFlight.current) return
    const bad = lines.find((l) => issueOf(l, lines) !== null)
    const kept = lines.filter((l) => (parseWhole(l.quantity) ?? 0) + (parseWhole(l.rejected) ?? 0) > 0)
    const problem = !invoice.trim() && !note.trim() ? 'Indiquez le numéro de la facture ou du bon de livraison.'
      : !receivedOn || receivedOn > today || receivedOn < delivery.order_date ? `Date de livraison : entre la commande (${formatDate(delivery.order_date)}) et aujourd’hui.`
        : bad ? `${itemOf(bad).description} : ${issueOf(bad, lines)}`
          : kept.length === 0 ? 'Indiquez ce qui a été livré.' : null
    setError(problem)
    if (problem) return
    inFlight.current = true
    receive.mutateAsync({
      orderId: delivery.order_id, invoiceNumber: invoice, deliveryNoteNumber: note, receivedOn, notes, submissionId,
      lines: kept.map((l) => {
        const entering = !!itemOf(l).store_item_id && parseWhole(l.quantity) !== 0
        return {
          orderItemId: l.orderItemId, quantity: parseWhole(l.quantity) ?? 0, inPacks: l.inPacks,
          batchNumber: entering && delivery.health ? l.batchNumber.trim() : null, expiryDate: entering && l.expiry.trim() ? parseExpiry(l.expiry) : null,
          rejected: parseWhole(l.rejected) ?? 0, rejectReason: l.rejectReason, locationId: entering ? placeOf(l) || null : null,
        }
      }),
    }).then((d) => navigate(d.entryId ? `/magasin/entrees/${d.entryId}` : '/magasin/livraisons', {
      replace: true,
      state: { noted: `Livraison enregistrée : ${[d.entryNumber && `entrée en stock ${d.entryNumber}`, d.otherNumber && `matériel et refus ${d.otherNumber}`].filter(Boolean).join(', ')}.` },
    }), () => { inFlight.current = false })
  }

  return (
    <StorePage title={`livraison de la commande ${delivery.order_number}`}>
      <form noValidate aria-label="Noter la livraison" className="max-w-5xl space-y-4" onChange={edited} onSubmit={(e) => { e.preventDefault(); send() }}>
        <p className="text-sm">
          <strong>{delivery.supplier_name}</strong> <CategoryBadge medical={delivery.medical} />, commandé le {formatDate(delivery.order_date)}. Comptez ce qui arrive avant de l’écrire ici. Si un article arrive en plusieurs lots, utilisez « Ajouter un autre lot ».
        </p>
        <div className="grid items-end gap-3 sm:grid-cols-3">
          <TextField label="N° de facture" value={invoice} maxLength={50} disabled={locked} onChange={(e) => setInvoice(e.target.value)} />
          <TextField label="N° du bon de livraison" value={note} maxLength={50} disabled={locked} onChange={(e) => setNote(e.target.value)} />
          <TextField label="Livré le" type="date" min={delivery.order_date} max={today} value={receivedOn} disabled={locked} onChange={(e) => setReceivedOn(e.target.value)} />
        </div>
        <fieldset disabled={locked} aria-label="Articles livrés" className="min-w-0">
          <EntryList entries={lines} onChange={(next) => { edited(); setLines(next) }} guided confirmOnEnter max={100} noun="article"
            confirmLabel="Valider l’article" problemOf={issueOf} summaryOf={summary}
            sibling={{ label: 'Ajouter un autre lot', when: (l) => !!itemOf(l).store_item_id, create: (l) => ({ ...newLine(itemOf(l)), inPacks: l.inPacks }) }}
            // Un article de la commande reste affiché : on écrit 0 s'il n'est pas livré.
            canRemove={(l) => lines.filter((x) => x.orderItemId === l.orderItemId).length > 1}
            renderForm={(l, _rank, change) => <LineFields line={l} item={itemOf(l)} health={delivery.health} locations={locations.data} placeId={placeOf(l)} onChange={(patch) => change({ ...l, ...patch })} />} />
        </fieldset>
        {!locked && uncounted.length > 0 && uncounted.length < lines.length && (
          <Button variant="outline" onClick={() => { edited(); setLines((all) => all.map((l) => (l.quantity.trim() ? l : { ...l, quantity: '0' }))) }}>Le reste n’est pas livré</Button>
        )}
        <TextField label="Remarques (facult.)" value={notes} maxLength={500} disabled={locked} onChange={(e) => setNotes(e.target.value)} />
        {message && <ErrorText>{message}{unsure && ' L’envoi est peut-être passé : la saisie est bloquée, appuyez sur « Réessayer ». Elle ne sera pas comptée deux fois.'}</ErrorText>}
        <div className="flex gap-2">
          <Button type="submit" variant="module" disabled={busy || loading}>{busy ? 'Envoi…' : unsure ? 'Réessayer' : 'Enregistrer la livraison'}</Button>
          {!busy && <Link to="/magasin/livraisons" className="inline-flex items-center px-3 text-sm underline">Annuler</Link>}
        </div>
      </form>
    </StorePage>
  )
}
