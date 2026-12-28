import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { awaitsDelivery, awaitsMe, inPurchaseUnits, isPending, isPrintable } from '../components/orderChecks'
import { OrderDecisionPanel } from '../components/OrderDecisionPanel'
import { OrderStatusBadge, OrdersTable } from '../components/OrderParts'
import { Badge, CategoryBadge, ErrorText, PurchasingPage } from '../components/Parts'
import { orderAwaitingText } from '../components/purchasingChecks'
import { CAPACITY_LABELS, decisionLabel, formatFcfa, formatNumber, paymentDaysLabel } from '../components/purchasingDisplay'
import { QuotesSection } from '../components/QuotesSection'
import { ReasonForm } from '../components/ReasonForm'
import { InvoicesTable } from '../components/InvoiceParts'
import { useOrderInvoices } from '../hooks/useInvoices'
import { useEndOrder, useOrder, useReopenOrder, useRequestOrders } from '../hooks/useOrders'
import type { OrderDetail, OrderItem, OrderReceipt, PurchaseKind, PurchaseOrder } from '../types'

const LINK_BUTTON = 'inline-flex min-h-9 items-center rounded-sm px-3 py-2 text-sm font-medium'

/** Écart entre le prix commandé et le prix estimé, taxes comprises. */
function PriceGap({ item }: { item: OrderItem }) {
  const paid = Math.round(((item.line_subtotal ?? 0) + (item.line_tax ?? 0)) / item.quantity)
  if (item.estimated_unit_price <= 0) return null
  const gap = Math.round((paid / item.estimated_unit_price - 1) * 100)
  return (
    <div className={`text-xs ${gap > 0 ? 'font-medium text-amber-900' : 'text-slate-600'}`}>
      {formatFcfa(paid)} taxes comprises, estimé {formatFcfa(item.estimated_unit_price)}{gap !== 0 && ` (${gap > 0 ? '+' : ''}${gap} %)`}
    </div>
  )
}

function Items({ detail }: { detail: OrderDetail }) {
  const { order: o, items } = detail
  const showReceived = ['ISSUED', 'CLOSED'].includes(o.status)
  const span = showReceived ? 4 : 3
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">Article</th>
          <th className="py-2 pr-3 text-right font-medium">Commandé</th>
          {showReceived && <th className="py-2 pr-3 text-right font-medium">Reçu</th>}
          <th className="py-2 pr-3 text-right font-medium">Prix hors taxes</th>
          <th className="py-2 text-right font-medium">Total, taxes comprises</th>
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <tr key={i.id} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3">{i.description}{i.asked_notes && <div className="text-xs text-slate-600">{i.asked_notes}</div>}</td>
            <td className="py-1.5 pr-3 text-right">{formatNumber(i.quantity)} × {i.unit_label}</td>
            {showReceived && (
              <td className="py-1.5 pr-3 text-right">
                {inPurchaseUnits(i.units_received, i.units_per_unit)}
                {i.units_left > 0 && <div className="text-xs text-slate-600">reste {inPurchaseUnits(i.units_left, i.units_per_unit)}</div>}
              </td>
            )}
            <td className="py-1.5 pr-3 text-right">{formatFcfa(i.unit_price)}{i.tax_rate > 0 && ` + ${String(i.tax_rate).replace('.', ',')} %`}<PriceGap item={i} /></td>
            <td className="py-1.5 text-right whitespace-nowrap">{formatFcfa((i.line_subtotal ?? 0) + (i.line_tax ?? 0))}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        {o.delivery_fee > 0 && <tr><td className="py-1.5 pr-3" colSpan={span}>Frais de livraison</td><td className="py-1.5 text-right whitespace-nowrap">{formatFcfa(o.delivery_fee)}</td></tr>}
        <tr className="font-semibold"><td className="py-2 pr-3" colSpan={span}>Total, taxes comprises</td><td className="py-2 text-right whitespace-nowrap">{formatFcfa(o.total_amount)}</td></tr>
      </tfoot>
    </table>
  )
}

function Receipts({ detail }: { detail: OrderDetail }) {
  const pharmacy = useCan('pharmacy.view')
  const store = useCan('store.view')
  const pageOf = (r: OrderReceipt) => (r.source === 'STORE' && store ? `/magasin/entrees/${r.id}` : r.source === 'PHARMACY' && pharmacy ? `/pharmacie/receptions/${r.id}` : null)
  const rejected = detail.receipts.some((r) => !r.cancelled_at && r.lines.some((l) => l.quantity_rejected > 0
    && detail.items.some((i) => i.description === l.description && i.units_left > 0)))
  if (detail.receipts.length === 0) return null
  return (
    <section aria-labelledby="receptions" className="space-y-1 text-sm">
      <h2 id="receptions" className="font-semibold text-(--mod)">Réceptions</h2>
      <ul className="space-y-1">
        {detail.receipts.map((r) => (
          <li key={r.id}>
            {pageOf(r) ? <Link className="text-(--mod) underline" to={pageOf(r) as string}>{r.number}</Link> : r.number}
            {' '}: reçue {r.source === 'STORE' ? 'au magasin ' : r.source === 'PHARMACY' ? 'à la pharmacie ' : ''}le {formatDate(r.received_on)}, notée par {r.received_by_name ?? '—'}
            {r.cancelled_at && <> <Badge tone="red">Annulée</Badge> {r.cancel_reason}</>}
            {!r.cancelled_at && r.lines.length > 0 && (
              <ul className="list-disc pl-5">
                {r.lines.map((l, n) => (
                  <li key={n}>
                    {l.description} : {formatNumber(l.quantity_received)} × {l.unit_label}
                    {l.quantity_rejected > 0 && <strong>, {formatNumber(l.quantity_rejected)} refusé{l.quantity_rejected > 1 ? 's' : ''} ({l.reject_reason})</strong>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {rejected && awaitsDelivery(detail.order) && (
        <p>Des articles ont été refusés : le fournisseur doit les remplacer. S’il ne le fait pas, le responsable des achats arrête la commande.</p>
      )}
    </section>
  )
}

/** Autres commandes déjà passées pour la même demande : elles comptent dans le montant à valider. */
function SiblingOrders({ order }: { order: PurchaseOrder }) {
  const siblings = useRequestOrders(order.purchase_request_id)
  if (siblings.isError) return <ErrorText>Autres commandes de la demande : {siblings.error.message}</ErrorText>
  const others = siblings.data?.filter((o) => o.id !== order.id && !['REFUSED', 'CANCELLED'].includes(o.status)) ?? []
  if (others.length === 0) return null
  return (
    <section aria-labelledby="autres" className="space-y-1">
      <h2 id="autres" className="font-semibold text-(--mod)">Autres commandes de la même demande</h2>
      <OrdersTable orders={others} withRequest={false} />
    </section>
  )
}

/** Factures reçues pour cette commande, et le chemin pour en saisir une. */
function OrderInvoices({ order }: { order: PurchaseOrder }) {
  const canRecord = useCan('purchasing.record_invoice')
  const invoices = useOrderInvoices(order.id)
  if (invoices.isError) return <ErrorText>Factures de la commande : {invoices.error.message}</ErrorText>
  // Annulée ou pas encore partie : plus rien à saisir, mais une facture déjà reçue reste visible.
  const open = canRecord && ['ISSUED', 'CLOSED'].includes(order.status)
  if (!open && !invoices.data?.length) return null
  return (
    <section aria-labelledby="factures" className="space-y-2 text-sm">
      <h2 id="factures" className="font-semibold text-(--mod)">Factures du fournisseur</h2>
      {invoices.data && (invoices.data.length > 0 ? <InvoicesTable invoices={invoices.data} withOrder={false} /> : <p>Aucune facture saisie.</p>)}
      {open && <Link to={`/achats/factures/nouvelle?commande=${order.id}`} className={`${LINK_BUTTON} bg-(--mod) text-white`}>Saisir une facture</Link>}
    </section>
  )
}

/** Un bon de commande : articles, écart avec la demande, décisions, livraisons. */
export function PurchaseOrderPage() {
  const { orderId = '' } = useParams()
  return <OrderScreen key={orderId} orderId={orderId} />
}

function OrderScreen({ orderId }: { orderId: string }) {
  const { user } = useAuth()
  const canView = useCan('purchasing.view')
  const canOrder = useCan('purchasing.order')
  const storeReceive = useCan('store.receive')
  const detail = useOrder(orderId)
  const end = useEndOrder()
  const reopen = useReopenOrder()
  const [action, setAction] = useState<'end' | 'reopen' | null>(null)
  if (!detail.data) {
    return (
      <PurchasingPage title="Achats : commande">
        {detail.isError ? <ErrorText>{detail.error.message}</ErrorText> : <p className="text-slate-600">Chargement…</p>}
        {canView && <p className="mt-3"><Link className="text-sm underline" to="/achats/commandes">← Toutes les commandes</Link></p>}
      </PurchasingPage>
    )
  }
  const o = detail.data.order
  const kind = o.kind as PurchaseKind
  const orderedByMe = o.ordered_by === user?.userId
  // Tout arrive au magasin.
  const receivable = awaitsDelivery(o) && !orderedByMe && storeReceive
  const printable = canView && isPrintable(o) && !o.correctable
  const canEnd = canOrder && (isPending(o) || (o.status === 'ISSUED' && o.delivery !== 'COMPLETE'))
  const canReopen = canOrder && o.status === 'CLOSED'
  const nothingReceived = o.delivery === 'NONE'
  const gap = o.approval_amount != null && o.request_total > 0 ? Math.round((o.approval_amount / o.request_total - 1) * 100) : null

  return (
    <PurchasingPage title={`Achats : commande ${o.order_number}`}>
      <div className="max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <OrderStatusBadge order={o} /> <CategoryBadge medical={o.medical} />
          {isPending(o) && <span>Attend {orderAwaitingText(o)}. Ne la passez pas encore au fournisseur.</span>}
        </div>
        {o.approval_amount != null && (
          <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            La demande a été approuvée pour {formatFcfa(o.request_total)}. Avec cette commande, elle {isPending(o) ? 'monterait' : 'montait'} à{' '}
            <strong>{formatFcfa(o.approval_amount)}</strong>{gap != null && gap > 0 && ` (+${gap} %)`}.
          </p>
        )}
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-slate-600">Fournisseur</dt><dd>{o.supplier_name}{detail.data.supplier?.phone && <div className="text-xs text-slate-600">{detail.data.supplier.phone}</div>}</dd></div>
          <div><dt className="text-xs text-slate-600">Préparée par</dt><dd>{o.ordered_by_name ?? '—'}, {formatDayTime(o.ordered_at)}</dd></div>
          <div><dt className="text-xs text-slate-600">Livraison prévue</dt><dd>{o.expected_on ? formatDate(o.expected_on) : 'Pas de date'}</dd></div>
          <div><dt className="text-xs text-slate-600">Paiement</dt><dd>{paymentDaysLabel(o.payment_days)}</dd></div>
          {o.signed_at && <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Bon signé par</dt><dd>{o.signed_by_name ?? '—'}, {formatDayTime(o.signed_at)}</dd></div>}
          <div className="sm:col-span-4">
            <dt className="text-xs text-slate-600">Demande</dt>
            <dd><Link className="text-(--mod) underline" to={`/achats/demandes/${o.purchase_request_id}`}>{o.request_number}</Link>, {o.requested_by_name} : {o.request_reason}</dd>
          </div>
          {o.selection_reason && <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Pourquoi ce fournisseur</dt><dd>{o.selection_reason}</dd></div>}
          {o.notes && <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Message au fournisseur</dt><dd>{o.notes}</dd></div>}
          {o.ended_at && (
            <div className="sm:col-span-4">
              <dt className="text-xs text-slate-600">{{ REFUSED: 'Refusée', CANCELLED: 'Annulée', CLOSED: 'Arrêtée (soldée)' }[o.status] ?? 'Terminée'} par {o.ended_by_name ?? '—'}, {formatDayTime(o.ended_at)}</dt>
              <dd>{o.end_reason}</dd>
            </div>
          )}
          {o.reopened_at && <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Rouverte par {o.reopened_by_name ?? '—'}, {formatDayTime(o.reopened_at)}</dt><dd>{o.reopen_reason}</dd></div>}
        </dl>

        <Items detail={detail.data} />
        {isPending(o) && canView && (
          <>
            <SiblingOrders order={o} />
            <QuotesSection requestId={o.purchase_request_id} kind={kind} open={false} ordered showEmpty />
          </>
        )}
        {detail.data.approvals.length > 0 && (
          <section aria-labelledby="decisions" className="space-y-1 text-sm">
            <h2 id="decisions" className="font-semibold text-(--mod)">Accord et signature</h2>
            <ul className="space-y-1">
              {detail.data.approvals.map((a) => (
                <li key={a.id}>
                  <Badge tone={a.decision === 'APPROVED' ? 'green' : 'red'}>{decisionLabel(a)}</Badge>
                  {' '}par {a.decided_by_name ?? '—'} ({CAPACITY_LABELS[a.capacity] ?? a.capacity}) le {formatDayTime(a.decided_at)}, pour {formatFcfa(a.amount)}
                  {a.reason && <div className="text-slate-700">« {a.reason} »</div>}
                </li>
              ))}
            </ul>
          </section>
        )}
        <Receipts detail={detail.data} />
        {canView && <OrderInvoices order={o} />}
        {awaitsMe(o) && <OrderDecisionPanel order={o} />}
        {awaitsDelivery(o) && orderedByMe && <p className="text-sm text-slate-700">Vous avez préparé cette commande : le magasinier notera la livraison.</p>}

        {o.status === 'ISSUED' && nothingReceived && canOrder && <p className="text-sm font-medium">Imprimez le bon et remettez-le au fournisseur : SIGAP ne le lui envoie pas.</p>}
        {o.status === 'CANCELLED' && o.issued_at && canOrder && <p className="text-sm font-medium">Si le fournisseur a déjà le bon, imprimez l’avis d’annulation et remettez-le-lui.</p>}
        {action === null && (
          <div className="flex flex-wrap items-center gap-2">
            {printable && <Link to={`/achats/commandes/${o.id}/bon`} className={`${LINK_BUTTON} bg-(--mod) text-white`}>{o.status === 'CANCELLED' ? 'Avis d’annulation à imprimer' : 'Bon de commande à imprimer'}</Link>}
            {receivable && (
              <Link to={`/magasin/livraisons/${o.id}`}
                className={`${LINK_BUTTON} bg-(--mod) text-white`}>Noter la livraison</Link>
            )}
            {canOrder && o.status === 'REFUSED' && <Link to={`/achats/demandes/${o.purchase_request_id}`} className={`${LINK_BUTTON} bg-(--mod) text-white`}>Préparer une autre commande</Link>}
            {canEnd && <Button variant="outline" onClick={() => { end.reset(); setAction('end') }}>{nothingReceived ? 'Annuler la commande…' : 'Arrêter la commande…'}</Button>}
            {canEnd && (
              <span className="text-xs text-slate-600">
                Prix ou quantité changé ? Une commande ne se modifie pas : {nothingReceived ? 'annulez-la' : 'arrêtez-la'}, puis refaites-en une depuis la demande.
              </span>
            )}
            {canReopen && <Button variant="outline" onClick={() => { reopen.reset(); setAction('reopen') }}>Rouvrir la commande…</Button>}
          </div>
        )}
        {action === 'end' && (
          <ReasonForm title={nothingReceived ? 'Annuler la commande' : 'Arrêter la commande'} label="Motif"
            placeholder={nothingReceived ? 'ex. le fournisseur n’a plus l’article' : 'ex. le fournisseur ne livrera pas le reste'}
            submitLabel={nothingReceived ? 'Annuler la commande' : 'Arrêter la commande'} missing="Indiquez le motif."
            warning={nothingReceived
              ? `C’est définitif. ${isPending(o) ? '' : 'Prévenez aussi le fournisseur. '}Les articles pourront être commandés de nouveau depuis la demande.`
              : 'Ce qui est reçu est gardé. Le reste ne sera plus attendu (commande soldée) et pourra être commandé ailleurs. Prévenez aussi le fournisseur.'}
            action={{ mutateAsync: (reason) => end.mutateAsync({ id: o.id, reason }), isPending: end.isPending, error: end.error }}
            onDone={() => setAction(null)} />
        )}
        {action === 'reopen' && (
          <ReasonForm title="Rouvrir la commande" label="Pourquoi la rouvrir" placeholder="ex. le fournisseur livre finalement le reste" submitLabel="Rouvrir la commande"
            missing="Indiquez pourquoi vous rouvrez cette commande."
            warning="Le reste sera de nouveau attendu, s’il n’a pas été commandé ailleurs entre-temps."
            action={{ mutateAsync: (reason) => reopen.mutateAsync({ id: o.id, reason }), isPending: reopen.isPending, error: reopen.error }}
            onDone={() => setAction(null)} />
        )}
        {canView && <p><Link className="text-sm underline" to="/achats/commandes">← Toutes les commandes</Link></p>}
      </div>
    </PurchasingPage>
  )
}
