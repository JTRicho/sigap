import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { parseExpiry } from '@/modules/pharmacy/components/pharmacyChecks'
import { canDeliver, pluralUnit } from '@/modules/pharmacy/components/pharmacyDisplay'
import { ErrorText } from '@/modules/purchasing/components/Parts'
import { addDays, fold, numberInput, parseWhole } from '@/modules/purchasing/components/purchasingChecks'
import { LocationField } from '../components/LocationField'
import { primaryPlace } from '../components/locations'
import { StorePage } from '../components/Parts'
import { receiptLineIssue, type ReceiptLineDraft } from '../components/storeChecks'
import { CountedTotal, UnitSelect } from '../components/UnitSelect'
import { countable, countedText, unitIssue } from '../components/units'
import { useDeliveries, useRecordReceipt, useStock, useSuppliers } from '../hooks/useStore'
import { useLocations } from '../hooks/useStoreSettings'
import type { LocationRow, StockRow } from '../types'

let counter = 0
function newLine(): ReceiptLineDraft {
  counter += 1
  return { key: `e${counter}`, itemId: '', batchNumber: '', expiry: '', quantity: '', counted: null, cost: '' }
}
const isBlank = (l: ReceiptLineDraft) => !l.itemId && !l.quantity.trim() && !l.batchNumber.trim()

function LineFields({ line, items, locations, placeId, noHealth, onChange }: { line: ReceiptLineDraft; items: StockRow[]; locations: LocationRow[] | undefined; placeId: string; noHealth: string | null; onChange: (patch: Partial<ReceiptLineDraft>) => void }) {
  const [search, setSearch] = useState('')
  const item = items.find((i) => i.item_id === line.itemId)
  const q = fold(search.trim())
  const options = items.filter((i) => i.item_id === line.itemId || !q || fold(`${i.name} ${i.code ?? ''}`).includes(q))
  const packs = countable(item?.units)
  const counted = line.counted
  const unit = counted?.unit ?? item?.unit_label ?? 'unité'
  return (
    <div className="space-y-3">
      <div className="grid items-end gap-3 sm:grid-cols-6">
        <TextField label="Chercher" className="sm:col-span-2" type="search" value={search} placeholder="nom ou code" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="Article" className="sm:col-span-4" value={line.itemId} placeholder={options.length === 0 ? '— aucun article trouvé —' : '— choisir —'}
          options={options.map((i) => ({ value: i.item_id, label: i.name }))}
          onChange={(e) => onChange({ itemId: e.target.value, counted: null, quantity: '', cost: '', batchNumber: '', expiry: '', locationId: undefined })} />
        {noHealth && q && options.length === 0 && <p className="text-sm text-slate-700 sm:col-span-6">{noHealth}</p>}
        {item?.kind === 'GENERAL' && (
          <TextField label="Péremption (facult.)" className="sm:col-span-2" value={line.expiry} maxLength={10} placeholder="ex. 03/2028" onChange={(e) => onChange({ expiry: e.target.value })} />
        )}
        {item?.kind === 'MEDICAL' && (
          <>
            <TextField label="N° de lot" className="sm:col-span-3" value={line.batchNumber} maxLength={50} onChange={(e) => onChange({ batchNumber: e.target.value })} />
            <TextField label="Péremption" className="sm:col-span-3" value={line.expiry} maxLength={10} placeholder="ex. 03/2028" onChange={(e) => onChange({ expiry: e.target.value })} />
          </>
        )}
        {item && <UnitSelect className="sm:col-span-2" units={packs} stockUnit={item.unit_label} value={counted} onChange={(next) => onChange({ counted: next })} />}
        <TextField label={`Quantité (en ${pluralUnit(unit, 2)})`} className="sm:col-span-2" inputMode="numeric" value={line.quantity} onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
        <TextField label={`Coût pour 1 ${unit} (FCFA, facult.)`} className="sm:col-span-2" inputMode="numeric" value={line.cost} onChange={(e) => onChange({ cost: numberInput(e.target.value) })} />
        {item && counted && <div className="sm:col-span-6"><CountedTotal counted={counted} quantity={line.quantity} stockUnit={item.unit_label} /></div>}
        {item && <LocationField label="Rangé à" className="sm:col-span-6" locations={locations} value={placeId} placeholder="à ranger plus tard" onChange={(id) => onChange({ locationId: id })} />}
      </div>
    </div>
  )
}

/** Enregistrer ce qui entre au magasin sans bon de commande (unités gratuites, achat direct), ou les fournitures déjà présentes au démarrage. */
export function StoreReceiptNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const facilityId = user?.facilityId ?? ''
  const stock = useStock(facilityId)
  const suppliers = useSuppliers(facilityId)
  const awaited = useDeliveries(facilityId)
  const locations = useLocations(facilityId)
  const placeOf = (l: ReceiptLineDraft) => l.locationId ?? primaryPlace(l.itemId, stock.data, locations.data)
  const record = useRecordReceipt()
  const today = todayIso()
  const inFlight = useRef(false)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [kind, setKind] = useState<'DELIVERY' | 'OPENING'>('DELIVERY')
  const [supplierId, setSupplierId] = useState('')
  const [invoice, setInvoice] = useState('')
  const [note, setNote] = useState('')
  const [receivedOn, setReceivedOn] = useState(today)
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<ReceiptLineDraft[]>(() => [newLine()])
  const [error, setError] = useState<string | null>(null)
  const delivery = kind === 'DELIVERY'
  const supplier = suppliers.data?.find((s) => s.id === supplierId)
  const health = !!supplier && supplier.supplies_health_products && canDeliver(supplier, today)
  const items = (stock.data ?? []).filter((i) => i.status === 'ACTIVE' && (i.kind === 'GENERAL' || health))
  const sameSupplier = delivery && supplier ? (awaited.data ?? []).filter((d) => d.supplier_name === supplier.name) : []
  const busy = record.isPending
  const noHealth = !supplier ? 'Un produit médical ? Choisissez d’abord son fournisseur, en haut.'
    : health ? null
      : supplier.supplies_health_products && supplier.authorization_expires_on && supplier.authorization_expires_on < today
        ? 'L’agrément de ce fournisseur pour les produits de santé est expiré : seules les fournitures sont proposées. Prévenez le médecin-chef.'
        : 'Ce fournisseur n’est pas agréé pour les produits de santé : seules les fournitures sont proposées.'
  const issueOf = (l: ReceiptLineDraft) => receiptLineIssue(l, items, today) ?? unitIssue(l.counted, countable(items.find((i) => i.item_id === l.itemId)?.units))

  function edited() {
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (record.error instanceof ServiceError && record.error.code !== null) {
      record.reset()
      setRequestId(crypto.randomUUID())
    }
  }

  function summary(l: ReceiptLineDraft) {
    const item = (stock.data ?? []).find((i) => i.item_id === l.itemId)
    const quantity = parseWhole(l.quantity) ?? 0
    const counted = l.counted
    const cost = parseWhole(l.cost)
    return {
      title: item?.name ?? 'Article à choisir',
      details: [countedText(quantity * (counted?.units ?? 1), item?.unit_label ?? 'unité', counted?.unit, counted?.units), l.batchNumber.trim() && `lot ${l.batchNumber.trim()}`, l.expiry.trim() && `périme ${l.expiry.trim()}`, cost != null && formatFcfa(cost * quantity),
        locations.data?.find((x) => x.id === placeOf(l))?.full_code]
        .filter(Boolean).join(', '),
      missing: issueOf(l) ?? undefined,
    }
  }

  function send() {
    if (inFlight.current) return
    const kept = lines.length > 1 && isBlank(lines[lines.length - 1]) ? lines.slice(0, -1) : lines
    const bad = kept.findIndex((l) => issueOf(l) !== null)
    const problem = delivery && !supplierId ? 'Choisissez le fournisseur.'
      : delivery && !invoice.trim() && !note.trim() ? 'Indiquez le numéro de la facture ou du bon de livraison.'
        : !receivedOn || receivedOn > today || receivedOn < addDays(today, -90) ? 'Date d’entrée : aujourd’hui ou dans les 90 derniers jours.'
          : kept.length === 0 ? 'Ajoutez au moins un article.'
            : bad >= 0 ? `Article ${bad + 1} : ${issueOf(kept[bad])}` : null
    setError(problem)
    if (problem) return
    inFlight.current = true
    record.mutateAsync({
      facilityId, kind, supplierId: supplierId || null, invoiceNumber: delivery ? invoice : '', deliveryNoteNumber: delivery ? note : '',
      receivedOn, notes, requestId,
      lines: kept.map((l) => {
        const item = items.find((i) => i.item_id === l.itemId)
        const medical = item?.kind === 'MEDICAL'
        return {
          itemId: l.itemId, batchNumber: medical ? l.batchNumber.trim() : null, expiryDate: l.expiry.trim() ? parseExpiry(l.expiry) : null,
          quantity: parseWhole(l.quantity) ?? 0, counted: l.counted, cost: parseWhole(l.cost), locationId: placeOf(l) || null,
        }
      }),
    }).then((r) => navigate(`/magasin/entrees/${r.id}`, { replace: true }), () => { inFlight.current = false })
  }

  const loadError = [stock, suppliers, locations].find((x) => x.isLoadingError)?.error
  const message = error ?? record.error?.message
  return (
    <StorePage title="nouvelle entrée">
      {loadError ? <ErrorText>{loadError.message}</ErrorText> : stock.isPending || suppliers.isPending || locations.isPending ? <p className="text-slate-600">Chargement…</p> : (
        <form noValidate aria-label="Nouvelle entrée" className="max-w-5xl space-y-4" onChange={edited} onSubmit={(e) => { e.preventDefault(); send() }}>
          <div className="grid gap-3 sm:grid-cols-4">
            <SelectField label="Ce qui entre" value={kind} disabled={busy} placeholder={null}
              options={[{ value: 'DELIVERY', label: 'Livraison sans commande' }, { value: 'OPENING', label: 'Stock de départ' }]}
              onChange={(e) => setKind(e.target.value as typeof kind)} />
            <SelectField label={delivery ? 'Fournisseur' : 'Fournisseur d’origine (médical)'} value={supplierId} disabled={busy} placeholder="— choisir —"
              options={(suppliers.data ?? []).filter((s) => s.status !== 'SUSPENDED').map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setSupplierId(e.target.value)} />
            {delivery && (
              <>
                <TextField label="N° de facture" value={invoice} maxLength={50} disabled={busy} onChange={(e) => setInvoice(e.target.value)} />
                <TextField label="N° du bon de livraison" value={note} maxLength={50} disabled={busy} onChange={(e) => setNote(e.target.value)} />
              </>
            )}
            <TextField label="Date d’entrée" type="date" value={receivedOn} max={today} min={addDays(today, -90)} disabled={busy} onChange={(e) => setReceivedOn(e.target.value)} />
            <TextField label="Remarques (facult.)" className="sm:col-span-3" value={notes} maxLength={500} disabled={busy} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {!delivery && <p className="text-sm text-slate-700">Pour noter, au démarrage, ce qui est déjà sur les étagères. Un article qui a déjà des livraisons ou des sorties n’a plus de stock de départ. Pour un produit médical, indiquez aussi le fournisseur agréé qui l’avait livré.</p>}
          {sameSupplier.length > 0 && (
            <div role="status" className="space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p>{sameSupplier.length === 1 ? 'Une commande est attendue' : 'Des commandes sont attendues'} chez ce fournisseur. Si c’est elle qui arrive, passez par la commande :</p>
              <ul className="list-disc pl-5">
                {sameSupplier.map((d) => (
                  <li key={d.order_id}><Link className="font-medium underline" to={`/magasin/livraisons/${d.order_id}`}>Noter la livraison de {d.order_number}</Link></li>
                ))}
              </ul>
            </div>
          )}
          {supplier && noHealth && <p className="text-sm text-slate-700">{noHealth}</p>}
          <p className="text-xs text-slate-600">Fournisseur absent de la liste ? Demandez au responsable des achats de l’ajouter.</p>
          <fieldset disabled={busy} aria-label="Articles reçus" className="min-w-0">
            <EntryList entries={lines} onChange={(next) => { edited(); setLines(next) }} create={newLine} startOpen confirmOnEnter max={100} noun="article"
              confirmLabel="Ajouter à l’entrée" problemOf={issueOf} summaryOf={summary}
              renderForm={(l, _rank, change) => <LineFields line={l} items={items} locations={locations.data} placeId={placeOf(l)} noHealth={noHealth} onChange={(patch) => change({ ...l, ...patch })} />} />
          </fieldset>
          {message && <ErrorText>{message}</ErrorText>}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer l’entrée'}</Button>
            {!busy && <Link to="/magasin/entrees" className="inline-flex items-center px-3 text-sm underline">Annuler</Link>}
          </div>
        </form>
      )}
    </StorePage>
  )
}
