import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '@/core/auth/useAuth'
import { ServiceError } from '@/core/data/serviceError'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { EntryList } from '@/core/ui/EntryList'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { TextAreaField } from '@/modules/laboratory/components/TextAreaField'
import {
  checkOrderLines, isOrdered, isValidQuote, orderLineIssue, orderTotals, parseRate, taxOf, usableSupplier, whyReasonNeeded, type OrderLineDraft,
} from '../components/orderChecks'
import { ErrorText, PurchasingPage } from '../components/Parts'
import { addDays, numberInput, parseWhole } from '../components/purchasingChecks'
import { formatFcfa, formatNumber, paymentDaysLabel } from '../components/purchasingDisplay'
import { useBudget, useCreateOrder, useQuotes } from '../hooks/useOrders'
import { useRequest, useSettings, useSuppliers } from '../hooks/usePurchasing'
import type { PurchaseKind, RequestDetail, RequestItem } from '../types'

type OrderEntry = OrderLineDraft & { key: string }

function toDraft(i: RequestItem, kind: PurchaseKind): OrderEntry {
  return {
    key: i.id, requestItemId: i.id, description: i.description, unitLabel: i.unit_label, left: i.quantity_left, quantity: String(i.quantity_left), price: '',
    // Les médicaments sont le plus souvent sans taxe ; pour le reste, l'acheteur la lit sur le devis.
    rate: kind === 'HEALTH' ? '0' : '',
  }
}

/** Montant d'une ligne complète, taxes comprises, ou null. */
function lineTotal(line: OrderLineDraft): number | null {
  const qty = parseWhole(line.quantity)
  const price = parseWhole(line.price)
  const rate = parseRate(line.rate)
  return qty != null && price != null && rate != null ? qty * price + taxOf(qty * price, rate) : null
}

/** Prix taxes comprises pour une unité, et son écart en % avec le prix estimé dans la demande. */
function unitPrice(line: OrderLineDraft, item: RequestItem): { withTax: number | null; gap: number } {
  const price = parseWhole(line.price)
  const rate = parseRate(line.rate)
  const withTax = price != null && rate != null ? price + taxOf(price, rate) : null
  return { withTax, gap: withTax != null && item.estimated_unit_price ? Math.round((withTax / item.estimated_unit_price - 1) * 100) : 0 }
}

function OrderLine({ line, item, onChange }: {
  line: OrderLineDraft
  item: RequestItem
  onChange: (patch: Partial<OrderLineDraft>) => void
}) {
  const whole = lineTotal(line)
  const { withTax, gap } = unitPrice(line, item)
  return (
    <fieldset aria-label={line.description} className="space-y-2">
      <legend className="mb-2 text-sm font-semibold text-slate-800">{line.description}</legend>
      {item.notes && <p className="text-xs text-slate-600">{item.notes}</p>}
      <div className="grid items-end gap-3 sm:grid-cols-4">
        <TextField label={`Quantité (${line.unitLabel})`} inputMode="numeric" value={line.quantity}
          onChange={(e) => onChange({ quantity: numberInput(e.target.value) })} />
        <TextField label={`Prix hors taxes pour 1 ${line.unitLabel}`} className="sm:col-span-2" inputMode="numeric" value={line.price}
          placeholder="FCFA" onChange={(e) => onChange({ price: numberInput(e.target.value) })} />
        <TextField label="TVA (%)" inputMode="decimal" value={line.rate} maxLength={6} placeholder="18, ou 0"
          onChange={(e) => onChange({ rate: numberInput(e.target.value) })} />
      </div>
      <p className="text-xs text-slate-600">
        Reste à commander : {formatNumber(line.left)}.
        {item.units_per_unit > 1 && <> 1 {line.unitLabel} = {formatNumber(item.units_per_unit)} unités de stock.</>}
        {' '}Prix estimé dans la demande : {formatFcfa(item.estimated_unit_price ?? 0)}, taxes comprises.
        {!isOrdered(line) ? <> <strong>Pas commandé cette fois.</strong></> : withTax != null && (
          <>
            {' '}Ici : <strong>{formatFcfa(withTax)}</strong> taxes comprises{gap !== 0 && ` (${gap > 0 ? '+' : ''}${gap} %)`}
            {whole != null && <>, soit {formatFcfa(whole)} pour la ligne</>}.
          </>
        )}
      </p>
    </fieldset>
  )
}

/** Préparer le bon de commande à partir d'une demande validée : /achats/demandes/:requestId/commander. */
export function PurchaseOrderFormPage() {
  const { requestId = '' } = useParams()
  const { user } = useAuth()
  const detail = useRequest(requestId, true)
  // Ouvre la saisie à la première relecture réussie, et ne la referme plus.
  const [opened, setOpened] = useState<RequestDetail | null>(null)
  if (!opened && detail.isFetchedAfterMount && detail.isSuccess && !detail.isFetching) setOpened(detail.data)
  if (!opened) {
    return (
      <PurchasingPage title="Achats : préparer une commande">
        {detail.isError ? <ErrorText>{detail.error.message}</ErrorText> : <p className="text-slate-600">Chargement…</p>}
      </PurchasingPage>
    )
  }
  const r = opened.request
  const problem = r.status !== 'APPROVED' ? 'Seule une demande approuvée se commande.'
    : opened.approvals.some((a) => a.decision === 'APPROVED' && a.decided_by === user?.userId)
      ? 'Vous avez donné un avis ou un accord sur cette demande : une autre personne doit préparer la commande.'
      : opened.items.every((i) => i.quantity_left === 0) ? 'Tout a déjà été commandé.' : null
  if (problem) {
    return (
      <PurchasingPage title={`Achats : commander la demande ${r.request_number}`}>
        <ErrorText>{problem}</ErrorText>
        <Link to={`/achats/demandes/${r.id}`} className="mt-3 inline-block text-sm underline">Voir la demande {r.request_number}</Link>
      </PurchasingPage>
    )
  }
  return <OrderForm detail={opened} />
}

function OrderForm({ detail }: { detail: RequestDetail }) {
  const r = detail.request
  const kind = r.kind as PurchaseKind
  const navigate = useNavigate()
  const quotes = useQuotes(r.id)
  const budget = useBudget(r.id)
  const suppliers = useSuppliers()
  const settings = useSettings()
  const create = useCreateOrder()
  const inFlight = useRef(false)
  const today = todayIso()
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID())
  const [supplierId, setSupplierId] = useState('')
  // Vide tant que la personne n'a pas touché à la date : on propose alors celle du devis, sinon celle de la demande.
  const [typedDate, setTypedDate] = useState<string | null>(null)
  const [deliveryFee, setDeliveryFee] = useState('')
  const [selectionReason, setSelectionReason] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<OrderEntry[]>(() => detail.items.filter((i) => i.quantity_left > 0).map((i) => toDraft(i, kind)))
  const [error, setError] = useState<string | null>(null)
  const busy = create.isPending
  const loading = quotes.isPending || budget.isPending || suppliers.isPending || settings.isPending
  // Seulement si rien n'a été lu : une relecture qui échoue ne doit pas effacer la saisie.
  const loadError = [quotes, budget, suppliers, settings].find((q) => q.data === undefined)?.error ?? null
  const { subtotal, tax, total } = orderTotals(lines, deliveryFee)
  const fee = parseWhole(deliveryFee) ?? 0
  const usable = (suppliers.data ?? []).filter((s) => usableSupplier(s, kind, today))
  const supplier = usable.find((s) => s.id === supplierId)
  const valid = (quotes.data ?? []).filter((q) => isValidQuote(q, today))
  const days = valid.find((q) => q.supplier_id === supplierId)?.delivery_days
  const proposed = days != null ? addDays(today, days) : r.needed_by && r.needed_by >= today ? r.needed_by : ''
  const expectedOn = typedDate ?? (supplierId ? proposed : '')
  const committed = budget.data?.committed ?? 0
  // Envoi au résultat inconnu : la commande est peut-être déjà comptée, ces contrôles seraient faux. La base tranche.
  const uncertain = create.error instanceof ServiceError && create.error.code === null
  const over = !uncertain && total > 0 && budget.data !== undefined && committed + total > budget.data.authorized
  const why = !uncertain && supplierId && total > 0 && settings.data ? whyReasonNeeded({
    supplierId, total, requestTotal: r.estimated_total, committed, threshold: settings.data.highValueThreshold,
    quotesRequired: settings.data.quotesRequired, quotes: quotes.data ?? [], today,
  }) : null

  function edited() {
    setError(null)
    // Après un refus de la base, une saisie modifiée repart avec un nouvel identifiant.
    if (create.error instanceof ServiceError && create.error.code !== null) {
      create.reset()
      setSubmissionId(crypto.randomUUID())
    }
  }

  function send() {
    if (inFlight.current) return
    if (!supplierId) return setError('Choisissez le fournisseur.')
    const problem = checkOrderLines(lines, deliveryFee)
    if (problem) return setError(problem)
    if (expectedOn && expectedOn < today) return setError('La date de livraison prévue est déjà passée.')
    if (why && !selectionReason.trim()) return setError(`${why} Écrivez pourquoi vous choisissez ce fournisseur.`)
    setError(null)
    inFlight.current = true
    create.mutateAsync({
      requestId: r.id, supplierId, expectedTotal: total, deliveryFee: fee, expectedOn: expectedOn || null, selectionReason, notes, submissionId,
      lines: lines.filter(isOrdered).map((l) => ({
        requestItemId: l.requestItemId, quantity: parseWhole(l.quantity) ?? 0, unitPrice: parseWhole(l.price) ?? 0, taxRate: parseRate(l.rate) ?? 0,
      })),
    }).then((saved) => navigate(`/achats/commandes/${saved.id}`, { replace: true }),
      // Seulement après un échec : enregistrée, la commande ne repart pas pendant le changement d'écran.
      () => { inFlight.current = false })
  }

  const itemOf = (l: OrderEntry) => detail.items.find((i) => i.id === l.requestItemId) as RequestItem

  function summary(l: OrderEntry) {
    if (!isOrdered(l)) return { title: l.description, details: 'pas commandé cette fois' }
    const amount = lineTotal(l)
    const { gap } = unitPrice(l, itemOf(l))
    return {
      title: l.description,
      details: [`${l.quantity} × ${l.unitLabel}`, amount != null && `${formatFcfa(amount)} taxes comprises`,
        gap !== 0 && `${gap > 0 ? '+' : ''}${gap} % par rapport au prix estimé`].filter(Boolean).join(', '),
      missing: orderLineIssue(l) ?? undefined,
    }
  }

  const message = error ?? create.error?.message
  return (
    <PurchasingPage title={`Achats : commander la demande ${r.request_number}`}>
      {loading ? <p className="text-slate-600">Chargement…</p> : loadError ? <ErrorText>{loadError.message}</ErrorText> : (
        <form noValidate aria-label="Préparer une commande" className="max-w-5xl space-y-4" onChange={edited} onSubmit={(e) => { e.preventDefault(); send() }}>
          <p className="text-sm">{r.reason}, demandé par {r.requested_by_name}{r.needed_by && `, souhaité pour le ${formatDate(r.needed_by)}`}.</p>
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <SelectField label="Fournisseur" className="sm:col-span-2" value={supplierId} disabled={busy} placeholder="— choisir —"
              options={usable.map((s) => {
                const quote = valid.find((q) => q.supplier_id === s.id)
                return { value: s.id, label: quote ? `${s.name}, devis de ${formatFcfa(quote.total_amount)}` : s.name }
              })} onChange={(e) => setSupplierId(e.target.value)} />
            <TextField label="Livraison prévue le" type="date" min={today} value={expectedOn} disabled={busy} onChange={(e) => setTypedDate(e.target.value)} />
          </div>
          {supplier && !expectedOn && <p className="text-xs text-slate-700">Sans date prévue, SIGAP ne pourra pas signaler un retard.</p>}
          {supplier && <p className="text-xs text-slate-600">Délai de paiement convenu : {paymentDaysLabel(supplier.payment_days).toLowerCase()}.</p>}
          {usable.length === 0 && (
            <p className="text-sm">
              {kind === 'HEALTH' ? 'Aucun fournisseur n’est agréé pour les produits de santé (accord du médecin-chef, puis du directeur).' : 'Aucun fournisseur utilisable : ajoutez-le dans « Fournisseurs ».'}
            </p>
          )}
          <p className="text-sm">Recopiez les prix du devis, hors taxes et remise déduite. Les précisions du demandeur sont imprimées sur le bon. Laissez la quantité vide pour un article que vous commanderez plus tard ou ailleurs.</p>
          <fieldset disabled={busy} aria-label="Articles à commander" className="min-w-0">
            <EntryList
              entries={lines}
              onChange={setLines}
              // Les articles viennent de la demande : rien ne s'ajoute ni ne se retire.
              canRemove={() => false}
              guided
              confirmOnEnter
              max={lines.length}
              noun="article"
              confirmLabel="Valider l’article"
              problemOf={orderLineIssue}
              summaryOf={summary}
              noticeOf={(l, folded) => folded && itemOf(l).notes && <p className="text-xs text-slate-600">{itemOf(l).notes}</p>}
              renderForm={(l, _rank, change) => (
                <OrderLine line={l} item={itemOf(l)} onChange={(patch) => change({ ...l, ...patch })} />
              )}
            />
          </fieldset>
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <TextField label="Frais de livraison, taxes comprises" inputMode="numeric" value={deliveryFee} disabled={busy} placeholder="FCFA, vide si aucun"
              onChange={(e) => setDeliveryFee(numberInput(e.target.value))} />
          </div>
          <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1 rounded-sm bg-slate-50 p-3 text-sm">
            <dt>Total hors taxes</dt><dd className="text-right">{formatFcfa(subtotal)}</dd>
            <dt>TVA</dt><dd className="text-right">{formatFcfa(tax)}</dd>
            <dt>Livraison</dt><dd className="text-right">{formatFcfa(fee)}</dd>
            <dt className="font-semibold">Total à payer</dt><dd className="text-right font-semibold">{formatFcfa(total)}</dd>
          </dl>
          {over && budget.data && (
            <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              {committed > 0 && <>Avec les {formatFcfa(committed)} déjà commandés, le total de la demande monte à {formatFcfa(committed + total)}. </>}
              Le montant accordé permet d’aller jusqu’à {formatFcfa(budget.data.authorized)} : le directeur devra accepter ce dépassement, puis le directeur financier signera.
            </p>
          )}
          {why && <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{why} Écrivez votre raison ci-dessous.</p>}
          <TextAreaField label={why ? 'Pourquoi ce fournisseur' : 'Pourquoi ce fournisseur (facultatif)'} rows={2} maxLength={500} className="max-w-2xl"
            value={selectionReason} disabled={busy} onChange={(e) => setSelectionReason(e.target.value)} />
          <TextAreaField label="Message au fournisseur, imprimé sur le bon (facultatif)" rows={2} maxLength={500} className="max-w-2xl"
            value={notes} disabled={busy} onChange={(e) => setNotes(e.target.value)} />
          {!over && <p className="text-xs text-slate-700">Le directeur financier signe le bon de commande avant qu’il parte chez le fournisseur.</p>}
          {message && <ErrorText>{message}{!error && uncertain && ' L’envoi est peut-être passé : réessayez sans rien changer, ou regardez d’abord les commandes de la demande.'}</ErrorText>}
          <div className="flex gap-2">
            <Button type="submit" variant="module" disabled={busy}>{busy ? 'Envoi…' : over ? 'Envoyer au directeur' : 'Envoyer à la signature'}</Button>
            {!busy && <Link to={`/achats/demandes/${r.id}`} className="inline-flex items-center px-3 text-sm underline">Annuler</Link>}
          </div>
        </form>
      )}
    </PurchasingPage>
  )
}
