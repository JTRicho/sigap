import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { formatFcfa } from '@/modules/cash/components/money'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { PharmacyNav } from '../components/PharmacyNav'
import {
  addDays, checkReceiptLines, parseExpiry, parseManufacturing, parseWhole, type ReceiptLineDraft,
} from '../components/pharmacyChecks'
import { canDeliver, formatQty, pluralUnit } from '../components/pharmacyDisplay'
import { useProducts, useRecordReceipt, useSuppliers } from '../hooks/usePharmacy'
import type { ProductRow } from '../types'

let lineCounter = 0
function emptyLine(): ReceiptLineDraft {
  lineCounter += 1
  return { key: `l${lineCounter}`, productId: '', batchNumber: '', expiry: '', manufactured: '', quantity: '', inPacks: false, cost: '', quarantine: false }
}

/** Ce que représente la ligne, en unités de délivrance et en FCFA (null si incomplet). */
function lineSummary(line: ReceiptLineDraft, product: ProductRow | undefined): { units: number | null; total: number | null } {
  if (!product) return { units: null, total: null }
  const qty = parseWhole(line.quantity)
  const units = qty == null ? null : (line.inPacks ? qty * product.units_per_purchase_unit : qty)
  const cost = line.cost.trim() ? parseWhole(line.cost) : null
  return { units, total: qty != null && cost != null ? qty * cost : null }
}

function LineEditor({ index, line, products, disabled, canRemove, onChange, onRemove }: {
  index: number
  line: ReceiptLineDraft
  products: ProductRow[]
  disabled: boolean
  canRemove: boolean
  onChange: (patch: Partial<ReceiptLineDraft>) => void
  onRemove: () => void
}) {
  const product = products.find((p) => p.id === line.productId)
  const packs = !!product && product.units_per_purchase_unit > 1
  const unitWord = product ? (line.inPacks ? (product.purchase_unit ?? 'conditionnement') : product.dispensing_unit) : 'unité'
  const { units, total } = lineSummary(line, product)
  const expiry = line.expiry.trim() ? parseExpiry(line.expiry) : null
  return (
    <fieldset className="space-y-2 rounded-sm border border-slate-200 p-3" aria-label={`Ligne ${index + 1}`}>
      <legend className="px-1 text-sm font-semibold text-slate-700">Ligne {index + 1}</legend>
      <div className="grid gap-3 sm:grid-cols-6">
        <SelectField label="Produit" className="sm:col-span-3" value={line.productId} disabled={disabled} placeholder="— choisir —"
          options={products.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
          onChange={(e) => onChange({ productId: e.target.value, inPacks: false })} />
        <TextField label="N° de lot" className="sm:col-span-1" value={line.batchNumber} maxLength={50} disabled={disabled}
          onChange={(e) => onChange({ batchNumber: e.target.value })} />
        <TextField label="Péremption" className="sm:col-span-1" value={line.expiry} maxLength={10} disabled={disabled}
          placeholder="ex. 03/2028" onChange={(e) => onChange({ expiry: e.target.value })} />
        <TextField label="Fabrication (facult.)" className="sm:col-span-1" value={line.manufactured} maxLength={10} disabled={disabled}
          placeholder="ex. 03/2026" onChange={(e) => onChange({ manufactured: e.target.value })} />
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-6">
        {packs ? (
          <SelectField label="Compté en" className="sm:col-span-2" value={line.inPacks ? 'packs' : 'units'} disabled={disabled}
            options={[
              { value: 'units', label: `${product.dispensing_unit}s (unités)` },
              { value: 'packs', label: `${product.purchase_unit ?? 'conditionnement'} (${formatQty(product.units_per_purchase_unit, product.dispensing_unit)})` },
            ]}
            onChange={(e) => onChange({ inPacks: e.target.value === 'packs' })} />
        ) : <div className="hidden sm:col-span-2 sm:block" />}
        <TextField label={`Quantité (${unitWord})`} className="sm:col-span-1" inputMode="numeric" value={line.quantity} disabled={disabled}
          onChange={(e) => onChange({ quantity: e.target.value.replace(/[^0-9 ]/g, '') })} />
        <TextField label={`Coût par ${unitWord} (FCFA, facult.)`} className="sm:col-span-2" inputMode="numeric" value={line.cost} disabled={disabled}
          onChange={(e) => onChange({ cost: e.target.value.replace(/[^0-9 ]/g, '') })} />
        <label className="flex items-center gap-2 pb-2 text-sm sm:col-span-1">
          <input type="checkbox" checked={line.quarantine} disabled={disabled} onChange={(e) => onChange({ quarantine: e.target.checked })} />
          À contrôler (quarantaine)
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span>
          {product && units != null && units > 0 && <>Entre en stock : <strong>{formatQty(units, product.dispensing_unit)}</strong></>}
          {expiry && <> · périme le {expiry.split('-').reverse().join('/')}</>}
          {total != null && <> · {formatFcfa(total)}</>}
          {line.quarantine && <> · mis de côté jusqu’au contrôle</>}
        </span>
        {canRemove && !disabled && (
          <button type="button" className="text-red-800 underline" onClick={onRemove}>Retirer la ligne {index + 1}</button>
        )}
      </div>
    </fieldset>
  )
}

/** Enregistrer une livraison d'un fournisseur agréé, justifiée par une facture ou un bon de livraison. */
export function PharmacyReceiptNewPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const facilityId = user?.facilityId ?? ''
  const products = useProducts()
  const suppliers = useSuppliers()
  const record = useRecordReceipt()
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

  const activeProducts = useMemo(() => (products.data ?? []).filter((p) => p.status === 'ACTIVE'), [products.data])
  const deliverable = (suppliers.data ?? []).filter((s) => canDeliver(s, today))
  const busy = record.isPending
  const locked = busy || confirming
  const grandTotal = lines.reduce<number | null>((sum, l) => {
    const t = lineSummary(l, activeProducts.find((p) => p.id === l.productId)).total
    return sum == null || t == null ? null : sum + t
  }, 0)

  function check(): string | null {
    if (!supplierId) return 'Choisissez le fournisseur.'
    if (!invoice.trim() && !deliveryNote.trim()) return 'Indiquez la pièce qui justifie la réception : numéro de facture ou de bon de livraison.'
    if (!receivedOn || receivedOn > today || receivedOn < addDays(today, -90)) return 'Date de réception : aujourd’hui ou dans les 90 derniers jours.'
    return checkReceiptLines(lines, activeProducts, receivedOn, today)
  }

  function send() {
    record.mutateAsync({
      facilityId, supplierId, invoiceNumber: invoice, deliveryNoteNumber: deliveryNote, orderReference: orderRef, receivedOn, notes, requestId,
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

  const loading = products.isPending || suppliers.isPending
  const loadError = products.error ?? suppliers.error

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : nouvelle réception">
      <PharmacyNav />
      {loading ? <p className="text-slate-600">Chargement…</p> : loadError ? <p role="alert" className="text-red-800">{loadError.message}</p> : (
        <form noValidate aria-label="Nouvelle réception" className="max-w-5xl space-y-4" onSubmit={(e) => {
          e.preventDefault()
          const problem = check()
          setError(problem)
          if (!problem) setConfirming(true)
        }}>
          {deliverable.length === 0 && (
            <p role="alert" className="text-sm text-red-800">
              Aucun fournisseur n’est agréé avec un justificatif valable : mettez à jour la fiche du fournisseur avant de recevoir sa livraison.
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
          <p className="text-xs text-slate-600">
            Au moins une pièce : facture ou bon de livraison. Dates de péremption au format 31/03/2028 ou 03/2028 (= fin du mois).
          </p>

          <div className="space-y-3">
            {lines.map((l, i) => (
              <LineEditor key={l.key} index={i} line={l} products={activeProducts} disabled={locked} canRemove={lines.length > 1}
                onChange={(patch) => setLines((all) => all.map((x) => (x.key === l.key ? { ...x, ...patch } : x)))}
                onRemove={() => setLines((all) => all.filter((x) => x.key !== l.key))} />
            ))}
            {!locked && lines.length < 100 && (
              <Button variant="outline" icon="plus" onClick={() => setLines((all) => [...all, emptyLine()])}>Ajouter une ligne</Button>
            )}
          </div>

          <TextAreaField label="Remarques (facultatif)" rows={2} maxLength={500} value={notes} disabled={locked} onChange={(e) => setNotes(e.target.value)} />

          {(error ?? record.error?.message) && <p role="alert" className="text-sm text-red-800">{error ?? record.error?.message}</p>}

          {confirming ? (
            <div role="alertdialog" aria-label="Confirmer la réception" className="space-y-2 rounded-sm border border-slate-300 bg-slate-50 p-3">
              <p className="text-sm">
                {lines.length} {pluralUnit('ligne', lines.length)} de {deliverable.find((s) => s.id === supplierId)?.name ?? 'ce fournisseur'}
                {grandTotal != null && grandTotal > 0 && <>, pour {formatFcfa(grandTotal)}</>}. Les lots entrent en stock
                {lines.some((l) => l.quarantine) ? ' (ceux « à contrôler » restent de côté)' : ''}. Une erreur se corrige en annulant la réception dans les 7 jours, tant que rien n’a été pris dans ses lots.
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
