import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { checkInvoice, invoiceSum, isInvoiced, ROUNDING_LIMIT, type InvoiceLineDraft } from '../components/invoiceChecks'
import { inPurchaseUnits, parseRate } from '../components/orderChecks'
import { ErrorText, PurchasingPage } from '../components/Parts'
import { addDays, numberInput, parseWhole } from '../components/purchasingChecks'
import { formatFcfa, formatNumber } from '../components/purchasingDisplay'
import { useInvoice, useOrderInvoicing, useOrdersToInvoice, useRecordInvoice } from '../hooks/useInvoices'
import { useOrder } from '../hooks/useOrders'
import { useSuppliers } from '../hooks/usePurchasing'
import type { InvoiceDetail, ItemInvoicing, OrderDetail } from '../types'

const text = (n: number) => String(n).replace('.', ',')

let counter = 0
function freeLine(over: Partial<InvoiceLineDraft> = {}): InvoiceLineDraft {
  counter += 1
  return { key: `libre-${counter}`, orderItemId: '', description: '', unitLabel: '', quantity: '1', price: '', rate: '', ...over }
}

/** Lignes proposées : ce qui est reçu et pas encore facturé, au prix du bon ; ou celles de la facture à refaire. */
function startLines(order: OrderDetail | null, invoicing: ItemInvoicing[], copy: InvoiceDetail | null): InvoiceLineDraft[] {
  const fromOrder = (order?.items ?? []).map((i): InvoiceLineDraft => {
    const known = invoicing.find((x) => x.order_item_id === i.id)
    const old = copy?.items.find((l) => l.purchase_order_item_id === i.id)
    const left = Math.max(0, Math.floor((known?.quantity_received ?? 0) - (known?.quantity_invoiced ?? 0)))
    return {
      key: i.id, orderItemId: i.id, description: i.description, unitLabel: i.unit_label,
      quantity: copy ? (old ? String(old.quantity) : '') : left > 0 ? String(left) : '',
      price: String(old?.unit_price ?? i.unit_price), rate: text(old?.tax_rate ?? i.tax_rate),
    }
  })
  const free = (copy?.items ?? []).filter((l) => !l.purchase_order_item_id)
    .map((l) => freeLine({ description: l.description, quantity: String(l.quantity), price: String(l.unit_price), rate: text(l.tax_rate) }))
  return fromOrder.length + free.length > 0 ? [...fromOrder, ...free] : [freeLine()]
}

/** Saisir une facture : ?commande=<id> (facture d'un bon), ?copie=<id> (refaire une facture refusée ou annulée), ou sans commande. */
export function SupplierInvoiceFormPage() {
  const [params] = useSearchParams()
  const copyId = params.get('copie') ?? ''
  const orderId = params.get('commande') ?? ''
  return <Loader key={`${copyId}|${orderId}`} copyId={copyId} askedOrderId={orderId} />
}

function Loader({ copyId, askedOrderId }: { copyId: string; askedOrderId: string }) {
  const copy = useInvoice(copyId, true)
  const copied = copyId && copy.isFetchedAfterMount && copy.isSuccess ? copy.data : null
  const orderId = copyId ? copied?.invoice.purchase_order_id ?? '' : askedOrderId
  const order = useOrder(orderId, true)
  const invoicing = useOrderInvoicing(orderId)
  // Ouvre la saisie quand tout est lu, et ne la referme plus.
  const [opened, setOpened] = useState<{ order: OrderDetail | null; invoicing: ItemInvoicing[]; copy: InvoiceDetail | null } | null>(null)
  const orderRead = orderId === '' || (order.isFetchedAfterMount && order.isSuccess && !order.isFetching && invoicing.isFetchedAfterMount && invoicing.isSuccess && !invoicing.isFetching)
  if (!opened && (copyId === '' || (copied !== null && !copy.isFetching)) && orderRead) {
    setOpened({ order: orderId ? order.data ?? null : null, invoicing: orderId ? invoicing.data ?? [] : [], copy: copied })
  }
  const problem = opened?.order && !['ISSUED', 'CLOSED'].includes(opened.order.order.status)
    ? `La commande ${opened.order.order.order_number} n’est jamais partie, ou elle est annulée : elle ne se facture pas.` : null
  if (opened && !problem) return <InvoiceForm {...opened} />
  const error = problem ?? copy.error?.message ?? order.error?.message ?? invoicing.error?.message
  return (
    <PurchasingPage title="Achats : saisir une facture">
      {error ? <ErrorText>{error}</ErrorText> : <p className="text-slate-600">Chargement…</p>}
      <p className="mt-3"><Link className="text-sm underline" to="/achats/factures">← Toutes les factures</Link></p>
    </PurchasingPage>
  )
}

function LineFields({ line, index, hint, disabled, onChange, onRemove }: {
  line: InvoiceLineDraft
  index: number
  hint: string | null
  disabled: boolean
  onChange: (patch: Partial<InvoiceLineDraft>) => void
  onRemove?: () => void
}) {
  const ordered = line.orderItemId !== ''
  return (
    <fieldset aria-label={ordered ? line.description : `Ligne ${index + 1}`} className="space-y-2 rounded-sm border border-slate-200 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-700">{ordered ? line.description : `Ligne ${index + 1}`}</legend>
      <div className="grid items-end gap-3 sm:grid-cols-4">
        {!ordered && <TextField label="Ce qui est facturé" className="sm:col-span-4" value={line.description} maxLength={200} disabled={disabled}
          placeholder="ex. consommation de novembre" onChange={(e) => onChange({ description: e.target.value })} />}
        <TextField label={ordered ? `Quantité facturée (${line.unitLabel})` : 'Quantité'} inputMode="numeric" value={line.quantity} disabled={disabled}
          onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
        <TextField label={ordered ? `Prix hors taxes pour 1 ${line.unitLabel}` : 'Montant hors taxes pour 1'} className="sm:col-span-2" inputMode="numeric" value={line.price}
          disabled={disabled} placeholder="FCFA" onChange={(e) => onChange({ price: numberInput(e.target.value) })} />
        <TextField label="TVA (%)" inputMode="decimal" value={line.rate} maxLength={6} disabled={disabled} placeholder="18, ou 0"
          onChange={(e) => onChange({ rate: numberInput(e.target.value) })} />
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600">
        <span>{hint}{!isInvoiced(line) && <strong> Pas sur cette facture.</strong>}</span>
        {onRemove && !disabled && <button type="button" className="text-red-800 underline" onClick={onRemove}>Retirer la ligne {index + 1}</button>}
      </div>
    </fieldset>
  )
}

function InvoiceForm({ order: detail, invoicing, copy }: { order: OrderDetail | null; invoicing: ItemInvoicing[]; copy: InvoiceDetail | null }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const order = detail?.order
  const old = copy?.invoice
  const facilityId = order?.facility_id ?? old?.facility_id ?? user?.facilityId ?? ''
  const suppliers = useSuppliers()
  const waiting = useOrdersToInvoice(facilityId, !order)
  const record = useRecordInvoice()
  const inFlight = useRef(false)
  const today = todayIso()
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID())
  const [supplierId, setSupplierId] = useState(order?.supplier_id ?? old?.supplier_id ?? '')
  const [reference, setReference] = useState(old?.supplier_reference ?? '')
  const [invoiceDate, setInvoiceDate] = useState(old?.invoice_date ?? '')
  // Vide tant que la personne n'y a pas touché : on propose la date selon le délai convenu.
  const [typedDue, setTypedDue] = useState<string | null>(old?.due_date ?? null)
  const [subject, setSubject] = useState(old?.subject ?? '')
  const [notes, setNotes] = useState(old?.notes ?? '')
  const [lines, setLines] = useState(() => startLines(detail, invoicing, copy))
  const [fee, setFee] = useState(old && old.delivery_fee > 0 ? String(old.delivery_fee) : '')
  const [aib, setAib] = useState(old && old.aib_amount > 0 ? String(old.aib_amount) : '')
  const [total, setTotal] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = record.isPending
  const supplier = suppliers.data?.find((s) => s.id === supplierId)
  const paymentDays = order?.payment_days ?? supplier?.payment_days ?? 0
  const dueDate = typedDue ?? (invoiceDate ? addDays(invoiceDate, paymentDays) : '')
  const { subtotal, tax, sum } = invoiceSum(lines, fee, aib)
  const printed = parseWhole(total)
  const gap = printed == null ? null : printed - sum
  const sameSupplier = order ? [] : (waiting.data ?? []).filter((o) => o.supplier_id === supplierId)

  function edited() {
    setError(null)
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (record.error instanceof ServiceError && record.error.code !== null) {
      record.reset()
      setSubmissionId(crypto.randomUUID())
    }
  }

  function change(key: string, patch: Partial<InvoiceLineDraft>) {
    setLines((all) => all.map((x) => (x.key === key ? { ...x, ...patch } : x)))
  }

  function send() {
    if (inFlight.current) return
    const problem = checkInvoice({ supplierId, reference, invoiceDate, dueDate, withOrder: !!order, subject, lines, fee, aib, total, today })
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    record.mutateAsync({
      facilityId, supplierId, reference: reference.trim(), invoiceDate, dueDate, orderId: order?.id ?? null, subject, notes, submissionId,
      lines: lines.filter(isInvoiced).map((l) => ({
        orderItemId: l.orderItemId || null, description: l.description, quantity: parseWhole(l.quantity) ?? 0, unitPrice: parseWhole(l.price) ?? 0,
        taxRate: parseRate(l.rate) ?? 0,
      })),
      deliveryFee: parseWhole(fee) ?? 0, aib: parseWhole(aib) ?? 0, total: printed ?? 0,
    }).then((saved) => navigate(`/achats/factures/${saved.id}`, { replace: true }), () => { inFlight.current = false })
  }

  function hintOf(l: InvoiceLineDraft): string | null {
    const item = detail?.items.find((i) => i.id === l.orderItemId)
    if (!item) return null
    const done = invoicing.find((x) => x.order_item_id === l.orderItemId)?.quantity_invoiced ?? 0
    return `Commandé ${formatNumber(item.quantity)}, reçu ${inPurchaseUnits(item.units_received, item.units_per_unit)}, déjà facturé ${formatNumber(done)}. `
      + `Prix du bon : ${formatFcfa(item.unit_price)} hors taxes.`
  }

  const message = error ?? record.error?.message
  const uncertain = !error && record.error instanceof ServiceError && record.error.code === null
  return (
    <PurchasingPage title={order ? `Achats : facture de la commande ${order.order_number}` : 'Achats : facture sans commande'}>
      {!order && suppliers.isPending ? <p className="text-slate-600">Chargement…</p> : !order && !suppliers.data ? <ErrorText>{suppliers.error?.message}</ErrorText> : (
        <form noValidate aria-label="Saisir une facture" className="max-w-5xl space-y-4" onChange={edited} onSubmit={(e) => { e.preventDefault(); send() }}>
          <p className="text-sm">
            {order ? (
              <>Facture de <strong>{order.supplier_name}</strong> pour la commande du {formatDate(order.order_date)}. Les quantités et les prix proposés viennent de la commande : corrigez-les d’après la facture papier.</>
            ) : 'Pour l’eau, l’électricité, un loyer, un dépannage… Si l’achat a un bon de commande, passez par la commande : SIGAP comparera les prix et les quantités.'}
          </p>
          <div className="grid items-end gap-3 sm:grid-cols-4">
            {!order && <SelectField label="Fournisseur" className="sm:col-span-2" value={supplierId} disabled={busy} placeholder="— choisir —"
              options={(suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name }))} onChange={(e) => setSupplierId(e.target.value)} />}
            <TextField label="Numéro écrit sur la facture" className="sm:col-span-2" value={reference} maxLength={50} disabled={busy} onChange={(e) => setReference(e.target.value)} />
            <TextField label="Date de la facture" type="date" max={today} value={invoiceDate} disabled={busy} onChange={(e) => setInvoiceDate(e.target.value)} />
            <TextField label="À payer avant le" type="date" min={invoiceDate || undefined} value={dueDate} disabled={busy} onChange={(e) => setTypedDue(e.target.value)} />
          </div>
          {sameSupplier.length > 0 && (
            <div role="status" className="space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p>Ce fournisseur a livré une commande dont la facture n’est pas saisie. Si c’est elle, passez par la commande :</p>
              <ul className="list-disc pl-5">
                {sameSupplier.map((o) => <li key={o.order_id}><Link className="font-medium underline" to={`/achats/factures/nouvelle?commande=${o.order_id}`}>Facture de la commande {o.order_number}</Link></li>)}
              </ul>
            </div>
          )}
          {!order && <TextField label="Pour quoi" className="max-w-2xl" value={subject} maxLength={200} disabled={busy} placeholder="ex. électricité de novembre" onChange={(e) => setSubject(e.target.value)} />}
          <div className="space-y-3">
            {lines.map((l, n) => (
              <LineFields key={l.key} line={l} index={n} hint={hintOf(l)} disabled={busy} onChange={(patch) => change(l.key, patch)}
                onRemove={!l.orderItemId && lines.length > 1 ? () => { edited(); setLines((all) => all.filter((x) => x.key !== l.key)) } : undefined} />
            ))}
            {!busy && lines.length < 100 && <Button variant="outline" icon="plus" onClick={() => { edited(); setLines((all) => [...all, freeLine()]) }}>{order ? 'Ajouter une ligne absente de la commande' : 'Ajouter une ligne'}</Button>}
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <TextField label="Frais de livraison, taxes comprises" inputMode="numeric" value={fee} disabled={busy} placeholder="FCFA, vide si aucun" onChange={(e) => setFee(numberInput(e.target.value))} />
            <TextField label="AIB ajouté sur la facture" inputMode="numeric" value={aib} disabled={busy} placeholder="FCFA, vide si aucun" onChange={(e) => setAib(numberInput(e.target.value))} />
            <TextField label="Total à payer écrit sur la facture" inputMode="numeric" value={total} disabled={busy} placeholder="FCFA" onChange={(e) => setTotal(numberInput(e.target.value))} />
          </div>
          <p className="text-xs text-slate-600">L’AIB est l’acompte sur impôt que certains fournisseurs ajoutent en bas de la facture. Recopiez-le s’il y figure.</p>
          <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1 rounded-sm bg-slate-50 p-3 text-sm">
            <dt>Vos lignes, hors taxes</dt><dd className="text-right">{formatFcfa(subtotal)}</dd>
            <dt>TVA</dt><dd className="text-right">{formatFcfa(tax)}</dd>
            <dt className="font-semibold">Total calculé, livraison et AIB compris</dt><dd className="text-right font-semibold">{formatFcfa(sum)}</dd>
            {gap !== null && (
              <><dt>Différence avec la facture</dt><dd className={`text-right ${Math.abs(gap) > ROUNDING_LIMIT ? 'font-semibold text-red-800' : ''}`}>{formatFcfa(gap)}</dd></>
            )}
          </dl>
          <TextAreaField label="Remarques (facultatif)" rows={2} maxLength={500} className="max-w-2xl" value={notes} disabled={busy} onChange={(e) => setNotes(e.target.value)} />
          {message && <ErrorText>{message}{uncertain && ' L’envoi est peut-être passé : réessayez sans rien changer, ou regardez d’abord la liste des factures.'}</ErrorText>}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : 'Enregistrer la facture'}</Button>
            {!busy && <Link to="/achats/factures" className="inline-flex items-center px-3 text-sm underline">Revenir à la liste</Link>}
          </div>
        </form>
      )}
    </PurchasingPage>
  )
}
