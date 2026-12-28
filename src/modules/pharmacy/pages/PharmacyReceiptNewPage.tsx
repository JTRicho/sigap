import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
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
import { useOpenOrders, useOrder } from '@/modules/purchasing/hooks/useOrders'
import type { OrderDetail, OrderItem } from '@/modules/purchasing/types'
import { PharmacyNav } from '../components/PharmacyNav'
import {
  addDays, checkReceiptLines, existingBatch, parseExpiry, parseManufacturing, parseWhole, receiptLineIssue, type ReceiptLineDraft,
} from '../components/pharmacyChecks'
import { BATCH_STATUS_LABELS, canDeliver, formatQty, pluralUnit } from '../components/pharmacyDisplay'
import { useFacilityBatches, useProducts, useReceivePharmacyOrder, useRecordReceipt, useSuppliers } from '../hooks/usePharmacy'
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

/** « 12 boîtes », ou « 1 250 comprimés » si le conditionnement a changé ou ne tombe pas juste. */
function unitsLeft(item: OrderItem, product: ProductRow | undefined): string {
  return item.units_left % item.units_per_unit === 0
    ? `${item.units_left / item.units_per_unit} × ${item.unit_label}`
    : formatQty(item.units_left, product?.dispensing_unit ?? 'unité')
}

/** Plus que ce qui reste à livrer, tous lots ensemble ? La base le refuserait aussi. */
function orderExcess(lines: ReceiptLineDraft[], item: OrderItem, product: ProductRow | undefined): string | null {
  const lots = lines.filter((l) => l.productId === item.product_id)
  const units = lots.reduce((sum, l) => sum + (lineSummary(l, product).units ?? 0), 0)
  return units > item.units_left
    ? `${lots.length > 1 ? 'tous lots ensemble, ' : ''}il reste ${unitsLeft(item, product)} à recevoir sur cette commande. Ce qui est en plus (unités gratuites…) se reçoit à part, sans la commande.` : null
}

function checkAgainstOrder(lines: ReceiptLineDraft[], items: OrderItem[], products: ProductRow[]): string | null {
  for (const item of items) {
    const excess = orderExcess(lines, item, products.find((p) => p.id === item.product_id))
    if (excess) return `${item.description} : ${excess}`
  }
  return null
}

function KnownBatch({ batch }: { batch: BatchRow }) {
  return (
    <p className="text-xs text-slate-700">
      Lot déjà en stock ({BATCH_STATUS_LABELS[batch.status as BatchStatus] ?? batch.status}, péremption {frDate(batch.expiry_date)}) : la quantité s’y ajoute
      {batch.status === 'QUARANTINE' || batch.status === 'SUSPENDED' ? ' et reste bloquée comme lui.' : '.'}
    </p>
  )
}

function LineEditor({ rank, line, ordered, products, batches, onChange }: {
  rank: number
  line: ReceiptLineDraft
  /** Ligne du bon de commande livré, s'il y en a un. */
  ordered?: OrderItem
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
  // Conditionnement changé depuis la commande : seules les unités sont sûres (la base refuse les boîtes).
  const repacked = !!ordered && !!product && ordered.units_per_unit !== product.units_per_purchase_unit
  const packs = !!product && product.units_per_purchase_unit > 1 && !repacked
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
        <TextField label="N° de lot" data-first={ordered ? '' : undefined} className="sm:col-span-1" value={line.batchNumber} maxLength={50}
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
      {ordered && !product && <p className="text-sm font-medium text-red-800">{ordered.description} : ne peut pas être reçu.</p>}
      {ordered && product && (
        <p className="text-xs text-slate-700">
          Reste à recevoir : <strong>{unitsLeft(ordered, product)}</strong>.{' '}
          {repacked ? 'Le conditionnement a changé depuis la commande : comptez en unités et indiquez le coût.' : (
            <>Prix de la commande : {formatFcfa(Math.round(((ordered.line_subtotal ?? 0) + (ordered.line_tax ?? 0)) / ordered.quantity))} pour
              1 {ordered.unit_label}, taxes comprises. Il est repris si vous laissez le coût vide.</>
          )}
        </p>
      )}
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
 * Enregistrer une livraison d'un fournisseur agréé, justifiée par une facture ou un bon de livraison.
 * ?commande=<id> : livraison d'un bon de commande des achats.
 */
export function PharmacyReceiptNewPage() {
  const [params] = useSearchParams()
  const orderId = params.get('commande') ?? ''
  return orderId ? <OrderReceipt key={orderId} orderId={orderId} /> : <ReceiptForm key="libre" order={null} />
}

function OrderReceipt({ orderId }: { orderId: string }) {
  const { user } = useAuth()
  const detail = useOrder(orderId, true)
  const [opened, setOpened] = useState<OrderDetail | null>(null)
  if (!opened && detail.isFetchedAfterMount && detail.isSuccess && !detail.isFetching) setOpened(detail.data)
  const problem = !opened ? null
    : opened.order.kind !== 'HEALTH' ? 'Cette commande ne contient pas de produits de santé : elle se reçoit dans les achats.'
      : !awaitsDelivery(opened.order) ? 'Cette commande n’attend pas de livraison.'
        : opened.order.ordered_by === user?.userId ? 'Vous avez passé cette commande : une autre personne enregistre la livraison.' : null
  if (opened && !problem) return <ReceiptForm order={opened} />
  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : nouvelle réception">
      <PharmacyNav />
      {problem || detail.isError ? <p role="alert" className="text-red-800">{problem ?? detail.error?.message}</p> : <p className="text-slate-600">Chargement…</p>}
      <p className="mt-3"><Link className="text-sm underline" to="/pharmacie/receptions">← Toutes les réceptions</Link></p>
    </ModulePage>
  )
}

function ReceiptForm({ order: detail }: { order: OrderDetail | null }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const facilityId = user?.facilityId ?? ''
  const products = useProducts()
  const suppliers = useSuppliers()
  const batches = useFacilityBatches(facilityId)
  const recordFree = useRecordReceipt()
  const recordOrder = useReceivePharmacyOrder()
  const record = detail ? recordOrder : recordFree
  const order = detail?.order
  const awaited = useMemo(() => (detail?.items ?? []).filter((i) => i.units_left > 0), [detail])
  const openOrders = useOpenOrders(facilityId, 'HEALTH', !detail)
  const today = todayIso()
  const [requestId] = useState(() => crypto.randomUUID())
  const [supplierId, setSupplierId] = useState(order?.supplier_id ?? '')
  const [invoice, setInvoice] = useState('')
  const [deliveryNote, setDeliveryNote] = useState('')
  const [orderRef, setOrderRef] = useState('')
  const [receivedOn, setReceivedOn] = useState(today)
  const [notes, setNotes] = useState('')
  const [drafts, setLines] = useState<ReceiptLineDraft[]>(() => (detail
    ? awaited.map((i) => emptyLine({ productId: i.product_id ?? '', inPacks: i.units_per_unit > 1 })) : [emptyLine()]))
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const activeProducts = useMemo(
    () => (products.data ?? []).filter((p) => p.status === 'ACTIVE' && (!detail || awaited.some((i) => i.product_id === p.id))),
    [products.data, detail, awaited],
  )
  // Conditionnement changé depuis la commande : on compte en unités.
  const lineOf = (l: ReceiptLineDraft) => {
    const item = awaited.find((i) => i.product_id === l.productId)
    const product = activeProducts.find((p) => p.id === l.productId)
    return item && product && item.units_per_unit !== product.units_per_purchase_unit && l.inPacks
      // Un nombre de boîtes ne devient pas un nombre d'unités : il se retape.
      ? { ...l, inPacks: false, quantity: '', cost: '' } : l
  }
  const lines = drafts.map(lineOf)
  const blocked = products.isSuccess ? awaited.filter((i) => !activeProducts.some((p) => p.id === i.product_id)) : []
  const sameSupplier = detail ? [] : (openOrders.data ?? []).filter((o) => o.supplier_id === supplierId && awaitsDelivery(o))
  const deliverable = (suppliers.data ?? []).filter((s) => canDeliver(s, today))
  const busy = record.isPending
  const locked = busy || confirming
  const grandTotal = lines.reduce<number | null>((sum, l) => {
    const t = lineSummary(l, activeProducts.find((p) => p.id === l.productId)).total
    return sum == null || t == null ? null : sum + t
  }, 0)

  const issueOf = (l: ReceiptLineDraft, all: ReceiptLineDraft[]): string | null => {
    const item = awaited.find((i) => i.product_id === l.productId)
    const product = activeProducts.find((p) => p.id === l.productId)
    if (item && !product) return 'ne peut pas être reçu.'
    return receiptLineIssue(l, all.filter((x) => x.key !== l.key), activeProducts, receivedOn, today, batches.data ?? [])
      ?? (item ? orderExcess(all, item, product) : null)
  }

  function summary(l: ReceiptLineDraft) {
    const product = activeProducts.find((p) => p.id === l.productId)
    const { units, total } = lineSummary(l, product)
    const expiry = parseExpiry(l.expiry)
    return {
      title: product?.name ?? awaited.find((i) => i.product_id === l.productId)?.description ?? 'Produit à choisir',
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
    if (order && receivedOn < order.order_date) return `Date de réception : pas avant la commande (${frDate(order.order_date)}).`
    return checkReceiptLines(lines, activeProducts, receivedOn, today, batches.data ?? []) ?? checkAgainstOrder(lines, awaited, activeProducts)
  }

  function send() {
    const input = {
      invoiceNumber: invoice, deliveryNoteNumber: deliveryNote, receivedOn, notes, requestId,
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
    }
    const sent = order
      ? recordOrder.mutateAsync({ ...input, orderId: order.id })
      : recordFree.mutateAsync({ ...input, facilityId, supplierId, orderReference: orderRef })
    sent.then((r) => navigate(`/pharmacie/receptions/${r.id}`, { replace: true }), () => setConfirming(false))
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
          {order && (
            <p className="text-sm">
              Livraison de la commande <strong>{order.order_number}</strong> du {frDate(order.order_date)}, chez <strong>{order.supplier_name}</strong>.
              Retirez les lignes qui ne sont pas livrées. Si un produit arrive en plusieurs lots, utilisez « Ajouter un autre lot ».
            </p>
          )}
          {blocked.length > 0 && (
            <p role="alert" className="text-sm text-red-800">
              {blocked.map((i) => i.description).join(', ')} : suspendu ou retiré du catalogue, donc pas de réception possible. Mettez
              {' '}ces articles de côté et prévenez le pharmacien responsable.{awaited.length > blocked.length && ' Retirez leur ligne pour recevoir le reste.'}
            </p>
          )}
          {!order && deliverable.length === 0 && (
            <p role="alert" className="text-sm text-red-800">
              Aucun fournisseur n’est agréé avec un agrément valable : il faut l’accord du médecin-chef, puis du directeur, avant de recevoir sa livraison.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {!order && (
              <SelectField label="Fournisseur (agréé)" value={supplierId} disabled={locked} placeholder="— choisir —"
                options={deliverable.map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setSupplierId(e.target.value)} />
            )}
            <TextField label="N° de facture" value={invoice} maxLength={50} disabled={locked} onChange={(e) => setInvoice(e.target.value)} />
            <TextField label="N° de bon de livraison" value={deliveryNote} maxLength={50} disabled={locked} onChange={(e) => setDeliveryNote(e.target.value)} />
            <TextField label="Reçu le" type="date" value={receivedOn} min={addDays(today, -90)} max={today} disabled={locked}
              onChange={(e) => setReceivedOn(e.target.value)} />
            {!order && <TextField label="Réf. de commande (facult.)" value={orderRef} maxLength={50} disabled={locked} onChange={(e) => setOrderRef(e.target.value)} />}
          </div>
          {sameSupplier.length > 0 && (
            <div role="status" className="space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p>
                {sameSupplier.length === 1 ? 'Une commande est attendue' : 'Des commandes sont attendues'} chez ce fournisseur. Si c’est elle qui arrive, passez par la commande :
              </p>
              <ul className="list-disc pl-5">
                {sameSupplier.map((o) => (
                  <li key={o.id}><Link className="font-medium underline" to={`/pharmacie/receptions/nouvelle?commande=${o.id}`}>Recevoir la commande {o.order_number}</Link> du {frDate(o.order_date)}</li>
                ))}
              </ul>
              <p>Continuez ici seulement pour ce qui n’est pas commandé, comme des unités gratuites (laissez alors leur coût vide).</p>
            </div>
          )}
          <p className="text-xs text-slate-600">
            Au moins une pièce : facture ou bon de livraison. Dates de péremption au format 31/03/2028 ou 03/2028 (= fin du mois).
          </p>

          <fieldset disabled={locked} aria-label="Produits reçus" className="min-w-0">
            <EntryList
              entries={lines}
              onChange={setLines}
              create={emptyLine}
              startOpen={!detail}
              guided={!!detail}
              confirmOnEnter
              max={100}
              noun="ligne"
              feminine
              confirmLabel="Ajouter à la réception"
              // Livraison d'une commande : le même produit arrive en plusieurs lots.
              sibling={detail ? {
                label: 'Ajouter un autre lot', when: (l) => l.productId !== '', create: (l) => emptyLine({ productId: l.productId, inPacks: l.inPacks }),
              } : undefined}
              canRemove={() => lines.length > 1}
              problemOf={issueOf}
              summaryOf={summary}
              // Ligne ouverte : le formulaire le dit déjà.
              noticeOf={(l, folded) => {
                const known = folded ? existingBatch(batches.data ?? [], l.productId, l.batchNumber) : undefined
                return known && <KnownBatch batch={known} />
              }}
              renderForm={(l, rank, change) => (
                <LineEditor rank={rank} line={l} ordered={awaited.find((x) => x.product_id === l.productId)} products={activeProducts} batches={batches.data ?? []}
                  // Produit d'une commande : compté comme il a été commandé.
                  onChange={(patch) => change({
                    ...l, ...patch, ...(detail && patch.productId ? { inPacks: awaited.some((a) => a.product_id === patch.productId && a.units_per_unit > 1) } : {}),
                  })} />
              )}
            />
          </fieldset>

          <TextAreaField label="Remarques (facultatif)" rows={2} maxLength={500} value={notes} disabled={locked} onChange={(e) => setNotes(e.target.value)} />

          {(error ?? record.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? record.error?.message}{unsure && ' L’envoi est peut-être passé : réessayez sans rien changer, ou regardez d’abord la liste des réceptions.'}</p>}

          {confirming ? (
            <div role="alertdialog" aria-label="Confirmer la réception" className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3">
              <p className="text-sm">
                {lines.length} {pluralUnit('ligne', lines.length)} de {order?.supplier_name ?? deliverable.find((s) => s.id === supplierId)?.name ?? 'ce fournisseur'}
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
