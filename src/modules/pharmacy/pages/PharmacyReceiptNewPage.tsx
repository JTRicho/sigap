import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { awaitsDelivery } from '@/modules/purchasing/components/orderChecks'
import { useOpenOrders } from '@/modules/purchasing/hooks/useOrders'
import { PharmacyNav } from '../components/PharmacyNav'
import {
  addDays, checkReceiptLines, existingBatch, parseExpiry, parseManufacturing, parseWhole, receiptLineIssue, type ReceiptLineDraft,
} from '../components/pharmacyChecks'
import { BATCH_STATUS_LABELS, canDeliver, formatQty, pluralUnit } from '../components/pharmacyDisplay'
import { useFacilityBatches, useProducts, useRecordReceipt, useSuppliers } from '../hooks/usePharmacy'
import type { BatchRow, BatchStatus, ProductRow } from '../types'

function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function frDate(iso: string): string {
  return iso.split('-').reverse().join('/')
}

let lineCounter = 0
function emptyLine(values: Partial<ReceiptLineDraft> = {}): ReceiptLineDraft {
  lineCounter += 1
  return { key: `l${lineCounter}`, productId: '', batchNumber: '', expiry: '', manufactured: '', quantity: '', inPacks: false, cost: '', quarantine: false, ...values }
}

/** Ce que représente la ligne, en unités de délivrance et en FCFA (null si incomplet). */
function lineSummary(line: ReceiptLineDraft, product: ProductRow | undefined): { units: number | null; total: number | null } {
  if (!product) return { units: null, total: null }
  const qty = parseWhole(line.quantity)
  const units = qty == null ? null : (line.inPacks ? qty * product.units_per_purchase_unit : qty)
  const cost = line.cost.trim() ? parseWhole(line.cost) : null
  return { units, total: qty != null && cost != null ? qty * cost : null }
}

function KnownBatch({ batch }: { batch: BatchRow }) {
  return (
    <p className="text-xs text-slate-700">
      Lot déjà en stock ({BATCH_STATUS_LABELS[batch.status as BatchStatus] ?? batch.status}, péremption {frDate(batch.expiry_date)}) : la quantité s’y ajoute
      {batch.status === 'QUARANTINE' || batch.status === 'SUSPENDED' ? ' et reste bloquée comme lui.' : '.'}
    </p>
  )
}

function LineEditor({ rank, line, products, batches, onChange }: {
  rank: number
  line: ReceiptLineDraft
  products: ProductRow[]
  batches: BatchRow[]
  onChange: (patch: Partial<ReceiptLineDraft>) => void
}) {
  const [search, setSearch] = useState('')
  const product = products.find((p) => p.id === line.productId)
  const q = fold(search.trim())
  const options = products.filter((p) => p.id === line.productId || !q || fold(`${p.name} ${p.code} ${p.inn ?? ''}`).includes(q))
  const productBatches = batches.filter((b) => b.product_id === line.productId && b.quantity_available > 0)
  const known = existingBatch(batches, line.productId, line.batchNumber)
  const listId = `lots-${line.key}`
  const packs = !!product && product.units_per_purchase_unit > 1
  const unitWord = product ? (line.inPacks ? (product.purchase_unit ?? 'conditionnement') : product.dispensing_unit) : 'unité'
  const { units, total } = lineSummary(line, product)
  const expiry = line.expiry.trim() ? parseExpiry(line.expiry) : null
  return (
    <fieldset className="space-y-2" aria-label={`Ligne ${rank}`}>
      <legend className="mb-2 text-sm font-semibold text-slate-800">Ligne {rank}</legend>
      <div className="grid gap-3 sm:grid-cols-6">
        <TextField label="Chercher le produit" className="sm:col-span-1" type="search" value={search}
          placeholder="nom ou code" onChange={(e) => setSearch(e.target.value)} />
        <SelectField label="Produit" className="sm:col-span-2" value={line.productId}
          placeholder={options.length === 0 ? '— aucun produit trouvé —' : '— choisir —'}
          options={options.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
          onChange={(e) => onChange({ productId: e.target.value, inPacks: false })} />
        <TextField label="N° de lot" className="sm:col-span-1" value={line.batchNumber} maxLength={50}
          list={productBatches.length > 0 ? listId : undefined}
          onChange={(e) => {
            const value = e.target.value
            const match = existingBatch(batches, line.productId, value)
            // Lot déjà en stock : on reprend sa péremption si elle n'est pas encore saisie.
            onChange(match && !line.expiry.trim() ? { batchNumber: value, expiry: frDate(match.expiry_date) } : { batchNumber: value })
          }} />
        {productBatches.length > 0 && (
          <datalist id={listId}>
            {productBatches.map((b) => <option key={b.id} value={b.batch_number}>{`périme le ${frDate(b.expiry_date)}`}</option>)}
          </datalist>
        )}
        <TextField label="Péremption" className="sm:col-span-1" value={line.expiry} maxLength={10}
          placeholder="ex. 03/2028" onChange={(e) => onChange({ expiry: e.target.value })} />
        <TextField label="Fabrication (facult.)" className="sm:col-span-1" value={line.manufactured} maxLength={10}
          placeholder="ex. 03/2026" onChange={(e) => onChange({ manufactured: e.target.value })} />
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-6">
        {packs ? (
          <SelectField label="Compté en" className="sm:col-span-2" value={line.inPacks ? 'packs' : 'units'}
            options={[
              { value: 'units', label: `${pluralUnit(product.dispensing_unit, 2)} (unités)` },
              { value: 'packs', label: `${product.purchase_unit ?? 'conditionnement'} (${formatQty(product.units_per_purchase_unit, product.dispensing_unit)})` },
            ]}
            onChange={(e) => onChange({ inPacks: e.target.value === 'packs' })} />
        ) : <div className="hidden sm:col-span-2 sm:block" />}
        <TextField label={`Quantité (${unitWord})`} className="sm:col-span-1" inputMode="numeric" value={line.quantity}
          onChange={(e) => onChange({ quantity: e.target.value.replace(/[^0-9 ]/g, '') })} />
        <TextField label={`Coût par ${unitWord} (FCFA, facult.)`} className="sm:col-span-2" inputMode="numeric" value={line.cost}
          onChange={(e) => onChange({ cost: e.target.value.replace(/[^0-9 ]/g, '') })} />
        <label className="flex items-center gap-2 pb-2 text-sm sm:col-span-1">
          <input type="checkbox" checked={line.quarantine} onChange={(e) => onChange({ quarantine: e.target.checked })} />
          À contrôler (quarantaine)
        </label>
      </div>
      {known && <KnownBatch batch={known} />}
      <p className="text-xs text-slate-600">
        {product && units != null && units > 0 && <>Entre en stock : <strong>{formatQty(units, product.dispensing_unit)}</strong></>}
        {expiry && <> · périme le {expiry.split('-').reverse().join('/')}</>}
        {total != null && <> · {formatFcfa(total)}</>}
        {line.quarantine && <> · mis de côté jusqu’au contrôle</>}
      </p>
    </fieldset>
  )
}

/**
 * Enregistrer ce qu'un fournisseur agréé remet directement à la pharmacie, avec sa facture ou son bon de livraison.
 * Ce qui est commandé par les achats arrive au magasin, qui l'envoie ensuite à la pharmacie.
 */
export function PharmacyReceiptNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const facilityId = user?.facilityId ?? ''
  const products = useProducts()
  const suppliers = useSuppliers()
  const batches = useFacilityBatches(facilityId)
  const record = useRecordReceipt()
  const openOrders = useOpenOrders(facilityId, 'HEALTH')
  const today = todayIso()
  const [requestId] = useState(() => crypto.randomUUID())
  const [supplierId, setSupplierId] = useState('')
  const [invoice, setInvoice] = useState('')
  const [deliveryNote, setDeliveryNote] = useState('')
  const [orderRef, setOrderRef] = useState('')
  const [receivedOn, setReceivedOn] = useState(today)
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<ReceiptLineDraft[]>(() => [emptyLine()])
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const activeProducts = useMemo(
    () => (products.data ?? []).filter((p) => p.status === 'ACTIVE'),
    [products.data],
  )
  const sameSupplier = (openOrders.data ?? []).filter((o) => o.supplier_id === supplierId && awaitsDelivery(o))
  const deliverable = (suppliers.data ?? []).filter((s) => canDeliver(s, today))
  const busy = record.isPending
  const locked = busy || confirming
  const grandTotal = lines.reduce<number | null>((sum, l) => {
    const t = lineSummary(l, activeProducts.find((p) => p.id === l.productId)).total
    return sum == null || t == null ? null : sum + t
  }, 0)

  const issueOf = (l: ReceiptLineDraft, all: ReceiptLineDraft[]): string | null => {
    return receiptLineIssue(l, all.filter((x) => x.key !== l.key), activeProducts, receivedOn, today, batches.data ?? [])
  }

  function summary(l: ReceiptLineDraft) {
    const product = activeProducts.find((p) => p.id === l.productId)
    const { units, total } = lineSummary(l, product)
    const expiry = parseExpiry(l.expiry)
    return {
      title: product?.name ?? 'Produit à choisir',
      details: [
        l.batchNumber.trim() && `lot ${l.batchNumber.trim().toUpperCase()}`,
        expiry && `périme le ${frDate(expiry)}`,
        l.manufactured.trim() && `fabriqué le ${frDate(parseManufacturing(l.manufactured) ?? l.manufactured.trim())}`,
        product && units ? formatQty(units, product.dispensing_unit) : '',
        total != null && formatFcfa(total),
        l.quarantine && 'à contrôler (quarantaine)',
      ].filter(Boolean).join(', '),
      missing: issueOf(l, lines) ?? undefined,
    }
  }

  function check(): string | null {
    if (!supplierId) return 'Choisissez le fournisseur.'
    if (!invoice.trim() && !deliveryNote.trim()) return 'Indiquez la pièce qui justifie la réception : numéro de facture ou de bon de livraison.'
    if (!receivedOn || receivedOn > today || receivedOn < addDays(today, -90)) return 'Date de réception : aujourd’hui ou dans les 90 derniers jours.'
    return checkReceiptLines(lines, activeProducts, receivedOn, today, batches.data ?? [])
  }

  function send() {
    record.mutateAsync({
      facilityId, supplierId, orderReference: orderRef, invoiceNumber: invoice, deliveryNoteNumber: deliveryNote, receivedOn, notes, requestId,
      lines: lines.map((l) => ({
        productId: l.productId,
        batchNumber: l.batchNumber,
        expiryDate: parseExpiry(l.expiry) ?? '',
        manufacturedOn: l.manufactured.trim() ? parseManufacturing(l.manufactured) : null,
        quantity: parseWhole(l.quantity) ?? 0,
        inPacks: l.inPacks,
        cost: l.cost.trim() ? parseWhole(l.cost) : null,
        quarantine: l.quarantine,
      })),
    }).then((r) => navigate(`/pharmacie/receptions/${r.id}`, { replace: true }), () => setConfirming(false))
  }

  const loading = products.isPending || suppliers.isPending || batches.isPending
  // Seulement si rien n'a été lu : une relecture qui échoue ne doit pas effacer la saisie.
  const loadError = [products, suppliers, batches].find((q) => q.data === undefined)?.error ?? null
  const unsure = !error && record.error instanceof ServiceError && record.error.code === null

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : nouvelle réception">
      <PharmacyNav />
      {loading ? <p className="text-slate-600">Chargement…</p> : loadError ? <p role="alert" className="text-red-800">{loadError.message}</p> : (
        <form noValidate aria-label="Nouvelle réception" className="max-w-5xl space-y-4" onSubmit={(e) => {
          e.preventDefault()
          record.reset()
          const problem = check()
          setError(problem)
          if (!problem) setConfirming(true)
        }}>
          {deliverable.length === 0 && (
            <p role="alert" className="text-sm text-red-800">
              Aucun fournisseur n’est agréé avec un agrément valable : il faut l’accord du médecin-chef, puis du directeur, avant de recevoir sa livraison.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField label="Fournisseur (agréé)" value={supplierId} disabled={locked} placeholder="— choisir —"
              options={deliverable.map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setSupplierId(e.target.value)} />
            <TextField label="N° de facture" value={invoice} maxLength={50} disabled={locked} onChange={(e) => setInvoice(e.target.value)} />
            <TextField label="N° de bon de livraison" value={deliveryNote} maxLength={50} disabled={locked} onChange={(e) => setDeliveryNote(e.target.value)} />
            <TextField label="Reçu le" type="date" value={receivedOn} min={addDays(today, -90)} max={today} disabled={locked}
              onChange={(e) => setReceivedOn(e.target.value)} />
            <TextField label="Réf. de commande (facult.)" value={orderRef} maxLength={50} disabled={locked} onChange={(e) => setOrderRef(e.target.value)} />
          </div>
          {sameSupplier.length > 0 && (
            <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              {sameSupplier.length === 1 ? 'Une commande est attendue' : 'Des commandes sont attendues'} chez ce fournisseur ({sameSupplier.map((o) => o.order_number).join(', ')}).
              {' '}Une commande se livre au magasin, qui vous enverra les produits. Continuez ici seulement pour ce qui n’est pas commandé.
            </p>
          )}
          <p className="text-xs text-slate-600">
            Au moins une pièce : facture ou bon de livraison. Dates de péremption au format 31/03/2028 ou 03/2028 (= fin du mois).
          </p>

          <fieldset disabled={locked} aria-label="Produits reçus" className="min-w-0">
            <EntryList
              entries={lines}
              onChange={setLines}
              create={emptyLine}
              startOpen
              confirmOnEnter
              max={100}
              noun="ligne"
              feminine
              confirmLabel="Ajouter à la réception"
              canRemove={() => lines.length > 1}
              problemOf={issueOf}
              summaryOf={summary}
              // Ligne ouverte : le formulaire le dit déjà.
              noticeOf={(l, folded) => {
                const known = folded ? existingBatch(batches.data ?? [], l.productId, l.batchNumber) : undefined
                return known && <KnownBatch batch={known} />
              }}
              renderForm={(l, rank, change) => (
                <LineEditor rank={rank} line={l} products={activeProducts} batches={batches.data ?? []}
                  onChange={(patch) => change({ ...l, ...patch })} />
              )}
            />
          </fieldset>

          <TextAreaField label="Remarques (facultatif)" rows={2} maxLength={500} value={notes} disabled={locked} onChange={(e) => setNotes(e.target.value)} />

          {(error ?? record.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? record.error?.message}{unsure && ' L’envoi est peut-être passé : réessayez sans rien changer, ou regardez d’abord la liste des réceptions.'}</p>}

          {confirming ? (
            <div role="alertdialog" aria-label="Confirmer la réception" className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3">
              <p className="text-sm">
                {lines.length} {pluralUnit('ligne', lines.length)} de {deliverable.find((s) => s.id === supplierId)?.name ?? 'ce fournisseur'}
                {grandTotal != null && grandTotal > 0 && <>, pour {formatFcfa(grandTotal)}</>}. Les lots entrent en stock
                {lines.some((l) => l.quarantine) ? ' (ceux « à contrôler » restent de côté)' : ''}. Une erreur se corrige en annulant la réception dans les 7 jours, tant que ses lots n’ont pas bougé.
              </p>
              <div className="flex gap-2">
                <Button variant="module" disabled={busy} onClick={send}>{busy ? 'Enregistrement…' : 'Oui, enregistrer la réception'}</Button>
                {!busy && <Button variant="outline" onClick={() => setConfirming(false)}>Revenir</Button>}
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button type="submit" variant="module">Enregistrer la réception</Button>
              <Button variant="outline" onClick={() => navigate('/pharmacie/receptions')}>Annuler</Button>
            </div>
          )}
        </form>
      )}
    </ModulePage>
  )
}
