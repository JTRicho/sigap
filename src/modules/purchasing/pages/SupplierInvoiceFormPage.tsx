import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import { checkInvoice, invoiceLineIssue, invoiceSum, isInvoiced, lineAmounts, parsePrice, priceInput, ROUNDING_LIMIT, type InvoiceLineDraft } from '../components/invoiceChecks'
import { inPurchaseUnits, parseRate } from '../components/orderChecks'
import { ErrorText, PurchasingPage } from '../components/Parts'
import { addDays, numberInput, parseWhole } from '../components/purchasingChecks'
import { formatFcfa, formatNumber } from '../components/purchasingDisplay'
import { useInvoice, useOrderInvoicing, useOrdersToInvoice, useRecordInvoice } from '../hooks/useInvoices'
import { useOrder } from '../hooks/useOrders'
import { useSuppliers } from '../hooks/usePurchasing'
import type { InvoiceDetail, ItemInvoicing, OrderDetail } from '../types'

const text = (n: number) => String(n).replace('.', ',')
const decimals = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** Prix du bon de commande, tel que cette facture l'imprimerait. */
function orderPrice(item: { unit_price: number; tax_rate: number }, includesTax: boolean): string {
  return priceInput(includesTax ? (item.unit_price * (100 + item.tax_rate)) / 100 : item.unit_price)
}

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
      price: old ? priceInput(old.unit_price) : orderPrice(i, copy?.items[0]?.price_includes_tax ?? false), rate: text(old?.tax_rate ?? i.tax_rate),
    }
  })
  const free = (copy?.items ?? []).filter((l) => !l.purchase_order_item_id)
    .map((l) => freeLine({ description: l.description, quantity: String(l.quantity), price: priceInput(l.unit_price), rate: text(l.tax_rate) }))
  return fromOrder.length + free.length > 0 ? [...fromOrder, ...free] : [freeLine()]
}

/** Saisir une facture : ?commande=<id> (facture d'un bon), ?copie=<id> (refaire une facture refusée ou annulée), les deux pour la rattacher à un autre bon, ou sans commande. */
export function SupplierInvoiceFormPage() {
  const [params] = useSearchParams()
  const copyId = params.get('copie') ?? ''
  const orderId = params.get('commande') ?? ''
  return <Loader key={`${copyId}|${orderId}`} copyId={copyId} askedOrderId={orderId} />
}

function LoadingPage({ error }: { error?: string }) {
  return (
    <PurchasingPage title="Achats : saisir une facture">
      {error ? <ErrorText>{error}</ErrorText> : <p className="text-slate-600">Chargement…</p>}
      <p className="mt-3"><Link className="text-sm underline" to="/achats/factures">← Toutes les factures</Link></p>
    </PurchasingPage>
  )
}

/** Lit d'abord la facture à refaire : c'est elle qui dit quelle commande relire. */
function Loader({ copyId, askedOrderId }: { copyId: string; askedOrderId: string }) {
  const copy = useInvoice(copyId, true)
  // Une fois lue, la saisie ne dépend plus des relectures.
  const [copied, setCopied] = useState<InvoiceDetail | null>(null)
  if (!copied && copyId && copy.isFetchedAfterMount && copy.isSuccess && !copy.isFetching) setCopied(copy.data)
  if (copyId && !copied) return <LoadingPage error={copy.error?.message} />
  if (copied && !['REFUSED', 'CANCELLED'].includes(copied.invoice.status)) return <LoadingPage error="Cette facture n’est ni refusée ni annulée : elle ne se ressaisit pas." />
  const orderId = askedOrderId || (copied?.invoice.purchase_order_id ?? '')
  return orderId ? <OrderLoader orderId={orderId} copy={copied} /> : <InvoiceForm order={null} invoicing={[]} copy={copied} />
}

function OrderLoader({ orderId, copy }: { orderId: string; copy: InvoiceDetail | null }) {
  const order = useOrder(orderId, true)
  const invoicing = useOrderInvoicing(orderId)
  const [opened, setOpened] = useState<{ order: OrderDetail; invoicing: ItemInvoicing[] } | null>(null)
  if (!opened && order.isFetchedAfterMount && order.isSuccess && !order.isFetching && invoicing.isFetchedAfterMount && invoicing.isSuccess && !invoicing.isFetching) {
    setOpened({ order: order.data, invoicing: invoicing.data })
  }
  if (!opened) return <LoadingPage error={order.error?.message ?? invoicing.error?.message} />
  const { order: o } = opened.order
  if (!['ISSUED', 'CLOSED'].includes(o.status)) return <LoadingPage error={`La commande ${o.order_number} n’est jamais partie, ou elle est annulée : elle ne se facture pas.`} />
  return <InvoiceForm order={opened.order} invoicing={opened.invoicing} copy={copy} />
}

function LineFields({ line, rank, hint, includesTax, onChange }: {
  line: InvoiceLineDraft
  rank: number
  hint: string | null
  includesTax: boolean
  onChange: (patch: Partial<InvoiceLineDraft>) => void
}) {
  const ordered = line.orderItemId !== ''
  return (
    <fieldset aria-label={ordered ? line.description : `Ligne ${rank}`} className="space-y-2">
      <legend className="mb-2 text-sm font-semibold text-slate-800">{ordered ? line.description : `Ligne ${rank}`}</legend>
      <div className="grid items-end gap-3 sm:grid-cols-4">
        {!ordered && <TextField label="Ce qui est facturé" className="sm:col-span-4" value={line.description} maxLength={200}
          placeholder="ex. consommation de novembre" onChange={(e) => onChange({ description: e.target.value })} />}
        <TextField label={ordered ? `Quantité facturée (${line.unitLabel})` : 'Quantité'} inputMode="numeric" value={line.quantity}
          onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
        <TextField label={`${ordered ? 'Prix' : 'Montant'} ${includesTax ? 'taxes comprises' : 'hors taxes'} pour 1${ordered ? ` ${line.unitLabel}` : ''}`} className="sm:col-span-2" inputMode="decimal" value={line.price}
          placeholder="FCFA" onChange={(e) => onChange({ price: numberInput(e.target.value) })} />
        <TextField label="TVA (%)" inputMode="decimal" value={line.rate} maxLength={6} placeholder="18, ou 0"
          onChange={(e) => onChange({ rate: numberInput(e.target.value) })} />
      </div>
      <p className="text-xs text-slate-600">{hint}{!isInvoiced(line) && <strong> Pas sur cette facture.</strong>}</p>
    </fieldset>
  )
}

/** Date limite pour une nouvelle date de facture, avec le délai de l'ancienne. */
function dueAfter(old: { invoice_date: string; due_date: string }, date: string): string {
  return addDays(date, Math.round((Date.parse(old.due_date) - Date.parse(old.invoice_date)) / 86_400_000))
}

function InvoiceForm({ order: detail, invoicing, copy }: { order: OrderDetail | null; invoicing: ItemInvoicing[]; copy: InvoiceDetail | null }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const order = detail?.order
  const old = copy?.invoice
  // Rattachée à un autre bon : les lignes repartent de ce bon.
  const sameOrder = (old?.purchase_order_id ?? null) === (order?.id ?? null)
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
  // Prix imprimés sur la facture : hors taxes, ou taxes comprises.
  const [includesTax, setIncludesTax] = useState((sameOrder && copy?.items[0]?.price_includes_tax) || false)
  const [subject, setSubject] = useState(old?.subject ?? '')
  const [notes, setNotes] = useState(old?.notes ?? '')
  const [lines, setLines] = useState(() => startLines(detail, invoicing, sameOrder ? copy : null))
  const [fee, setFee] = useState(old && old.delivery_fee > 0 ? String(old.delivery_fee) : '')
  const [aib, setAib] = useState(old && old.aib_amount > 0 ? String(old.aib_amount) : '')
  const [deduction, setDeduction] = useState(old && old.deduction > 0 ? String(old.deduction) : '')
  const [total, setTotal] = useState('')
  const [error, setError] = useState<string | null>(null)
  const busy = record.isPending
  const supplier = suppliers.data?.find((s) => s.id === supplierId)
  const paymentDays = order?.payment_days ?? supplier?.payment_days ?? null
  const dueDate = typedDue ?? (invoiceDate && paymentDays !== null ? addDays(invoiceDate, paymentDays) : '')
  const { subtotal, tax, sum } = invoiceSum(lines, includesTax, { fee, aib, deduction })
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

  /** Une facture à refaire garde son délai quand sa date est corrigée. */
  function changeDate(date: string) {
    if (old && date && typedDue === (invoiceDate ? dueAfter(old, invoiceDate) : old.due_date)) setTypedDue(dueAfter(old, date))
    setInvoiceDate(date)
  }

  function changeTaxMode(next: boolean) {
    setIncludesTax(next)
    // Les prix repris du bon suivent ; un prix tapé reste tel quel.
    setLines((all) => all.map((l) => {
      const item = detail?.items.find((i) => i.id === l.orderItemId)
      return item && l.price === orderPrice(item, includesTax) ? { ...l, price: orderPrice(item, next) } : l
    }))
  }

  function send() {
    if (inFlight.current) return
    const problem = checkInvoice({ supplierId, reference, invoiceDate, dueDate, withOrder: !!order, subject, lines, includesTax, extras: { fee, aib, deduction }, total, today })
    if (problem) return setError(problem)
    setError(null)
    inFlight.current = true
    record.mutateAsync({
      facilityId, supplierId, reference: reference.trim(), invoiceDate, dueDate, orderId: order?.id ?? null, subject, notes, submissionId,
      lines: lines.filter(isInvoiced).map((l) => ({
        orderItemId: l.orderItemId || null, description: l.description, quantity: parseWhole(l.quantity) ?? 0, unitPrice: parsePrice(l.price) ?? 0,
        taxRate: parseRate(l.rate) ?? 0,
      })),
      deliveryFee: parseWhole(fee) ?? 0, aib: parseWhole(aib) ?? 0, deduction: parseWhole(deduction) ?? 0, pricesIncludeTax: includesTax,
      replacesId: old?.id ?? null, total: printed ?? 0,
    }).then((saved) => navigate(`/achats/factures/${saved.id}`, { replace: true }), () => { inFlight.current = false })
  }

  function hintOf(l: InvoiceLineDraft): string | null {
    const item = detail?.items.find((i) => i.id === l.orderItemId)
    if (!item) return null
    const done = invoicing.find((x) => x.order_item_id === l.orderItemId)?.quantity_invoiced ?? 0
    return `Commandé ${formatNumber(item.quantity)}, reçu ${inPurchaseUnits(item.units_received, item.units_per_unit)}, déjà facturé ${formatNumber(done)}. `
      + `Prix du bon : ${decimals.format(includesTax ? (item.unit_price * (100 + item.tax_rate)) / 100 : item.unit_price)} FCFA ${includesTax ? 'taxes comprises' : 'hors taxes'}.`
  }

  function summary(l: InvoiceLineDraft) {
    const title = l.description.trim() || 'À décrire'
    if (!isInvoiced(l)) return { title, details: 'pas sur cette facture' }
    const quantity = parseWhole(l.quantity)
    const price = parsePrice(l.price)
    const rate = parseRate(l.rate)
    const amounts = quantity != null && price != null && rate != null ? lineAmounts(quantity, price, rate, includesTax) : null
    return {
      title,
      details: [
        `${l.quantity || '?'}${l.unitLabel ? ` × ${l.unitLabel}` : ''}${price != null ? ` à ${decimals.format(price)} FCFA ${includesTax ? 'taxes comprises' : 'hors taxes'}` : ''}`,
        rate != null && `TVA ${decimals.format(rate)} %`,
        amounts && `${formatFcfa(amounts.subtotal + amounts.tax)} en tout`,
      ].filter(Boolean).join(', '),
      missing: invoiceLineIssue(l) ?? undefined,
    }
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
            <TextField label="Date de la facture" type="date" max={today} value={invoiceDate} disabled={busy} onChange={(e) => changeDate(e.target.value)} />
            <TextField label="À payer au plus tard le" type="date" min={invoiceDate || undefined} value={dueDate} disabled={busy} onChange={(e) => setTypedDue(e.target.value)} />
          </div>
          {invoiceDate && !dueDate && <p className="text-xs text-slate-600">Aucun délai de paiement n’est noté pour ce fournisseur : recopiez la date limite de la facture, ou celle convenue.</p>}
          {!order && <p className="text-xs text-slate-600">Fournisseur absent de la liste ? Demandez au responsable des achats de l’ajouter.</p>}
          {sameSupplier.length > 0 && (
            <div role="status" className="space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p>Ce fournisseur a une commande pas encore facturée. Si cette facture est la sienne, même pour un acompte, passez par la commande :</p>
              <ul className="list-disc pl-5">
                {sameSupplier.map((o) => <li key={o.order_id}><Link className="font-medium underline" to={`/achats/factures/nouvelle?commande=${o.order_id}${old ? `&copie=${old.id}` : ''}`}>Facture de la commande {o.order_number}</Link>{!o.delivered && ' (pas encore livrée)'}</li>)}
              </ul>
            </div>
          )}
          {!order && <TextField label="Pour quoi" className="max-w-2xl" value={subject} maxLength={200} disabled={busy} placeholder="ex. électricité de novembre" onChange={(e) => setSubject(e.target.value)} />}
          <fieldset className="flex flex-wrap gap-x-5 gap-y-1 text-sm" disabled={busy}>
            <legend className="mb-1 font-semibold text-(--mod)">Les prix écrits sur la facture sont</legend>
            {[{ value: false, label: 'hors taxes' }, { value: true, label: 'taxes comprises' }].map((c) => (
              <label key={c.label} className="flex items-center gap-1.5">
                <input type="radio" name="taxe" checked={includesTax === c.value} onChange={() => changeTaxMode(c.value)} />{c.label}
              </label>
            ))}
          </fieldset>
          <fieldset disabled={busy} aria-label="Lignes de la facture" className="min-w-0">
            <EntryList
              entries={lines}
              onChange={(next) => { edited(); setLines(next) }}
              create={freeLine}
              startOpen={!order && !copy}
              guided={!!order || !!copy}
              confirmOnEnter
              max={100}
              noun="ligne"
              feminine
              confirmLabel="Ajouter à la facture"
              addLabel={order ? 'Ajouter une ligne absente de la commande' : undefined}
              canRemove={(l) => !l.orderItemId && lines.length > 1}
              problemOf={invoiceLineIssue}
              summaryOf={summary}
              // Commandé, reçu, prix du bon : à comparer avec la facture sans ouvrir la ligne.
              noticeOf={(l, folded) => folded && hintOf(l) && <p className="text-xs text-slate-600">{hintOf(l)}</p>}
              renderForm={(l, rank, change) => (
                <LineFields line={l} rank={rank} hint={hintOf(l)} includesTax={includesTax} onChange={(patch) => change({ ...l, ...patch })} />
              )}
            />
          </fieldset>
          <div className="grid items-end gap-3 sm:grid-cols-2">
            <TextField label="Frais de livraison, taxes comprises" inputMode="numeric" value={fee} disabled={busy} placeholder="FCFA, vide si aucun" onChange={(e) => setFee(numberInput(e.target.value))} />
            <TextField label="AIB ajouté sur la facture" inputMode="numeric" value={aib} disabled={busy} placeholder="FCFA, vide si aucun" onChange={(e) => setAib(numberInput(e.target.value))} />
            <TextField label="Remise ou acompte à déduire, taxes comprises" inputMode="numeric" value={deduction} disabled={busy} placeholder="FCFA, vide si aucun" onChange={(e) => setDeduction(numberInput(e.target.value))} />
            <TextField label="Total à payer écrit sur la facture" inputMode="numeric" value={total} disabled={busy} placeholder="FCFA" onChange={(e) => setTotal(numberInput(e.target.value))} />
          </div>
          <p className="text-xs text-slate-600">L’AIB est l’acompte sur impôt que certains fournisseurs ajoutent en bas de la facture. Recopiez-le s’il y figure. À déduire : une remise en bas de facture, ou un acompte déjà facturé à part.</p>
          <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1 rounded-sm bg-slate-50 p-3 text-sm">
            <dt>Vos lignes, hors taxes</dt><dd className="text-right">{formatFcfa(subtotal)}</dd>
            <dt>TVA</dt><dd className="text-right">{formatFcfa(tax)}</dd>
            <dt className="font-semibold">Total calculé, avec livraison, AIB et déduction</dt><dd className="text-right font-semibold">{formatFcfa(sum)}</dd>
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
