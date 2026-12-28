import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { AdvicePanel, DecisionPanel } from '../components/DecisionPanel'
import { OrdersTable } from '../components/OrderParts'
import { Badge, CategoryBadge, ErrorText, PurchasingPage, RequestStatusBadge } from '../components/Parts'
import { PricingPanel } from '../components/PricingPanel'
import { EDITABLE_STATUSES, OPEN_STATUSES, progressText } from '../components/purchasingChecks'
import { CAPACITY_LABELS, REQUEST_STATUS_LABELS, decisionLabel, formatFcfa, formatNumber } from '../components/purchasingDisplay'
import { QuotesSection } from '../components/QuotesSection'
import { ReasonForm } from '../components/ReasonForm'
import { useRequestOrders } from '../hooks/useOrders'
import { useCancelRequest, useCloseRequest, useRequest } from '../hooks/usePurchasing'
import type { Approval, PurchaseKind, RequestDetail } from '../types'

function Items({ detail }: { detail: RequestDetail }) {
  const ordered = detail.items.some((i) => i.quantity_ordered > 0)
  const priced = detail.request.estimated_total > 0
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">Article</th>
          <th className="py-2 pr-3 text-right font-medium">Quantité</th>
          {priced && <th className="py-2 pr-3 text-right font-medium">Prix estimé, taxes comprises</th>}
          {priced && <th className="py-2 pr-3 text-right font-medium">Total</th>}
          {ordered && <th className="py-2 text-right font-medium">Déjà commandé</th>}
        </tr>
      </thead>
      <tbody>
        {detail.items.map((i) => (
          <tr key={i.id} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3">{i.description}{i.notes && <div className="text-xs text-slate-600">{i.notes}</div>}</td>
            <td className="py-1.5 pr-3 text-right">
              {formatNumber(i.quantity)} × {i.unit_label}
              {i.units_per_unit > 1 && <div className="text-xs text-slate-600">1 {i.unit_label} = {formatNumber(i.units_per_unit)} unités de stock</div>}
            </td>
            {priced && <td className="py-1.5 pr-3 text-right ">{formatFcfa(i.estimated_unit_price ?? 0)}<div className="text-xs text-slate-600">pour 1 {i.unit_label}</div></td>}
            {priced && <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(i.estimated_total ?? 0)}</td>}
            {ordered && <td className="py-1.5 text-right">{formatNumber(i.quantity_ordered)}</td>}
          </tr>
        ))}
      </tbody>
      {priced && (
        <tfoot>
          <tr className="font-semibold">
            <td className="py-2 pr-3" colSpan={3}>Total estimé, taxes comprises</td>
            <td className="py-2 pr-3 text-right whitespace-nowrap">{formatFcfa(detail.request.estimated_total)}</td>
            {ordered && <td />}
          </tr>
        </tfoot>
      )}
    </table>
  )
}

function Decisions({ detail }: { detail: RequestDetail }) {
  if (detail.approvals.length === 0) return null
  const { round, content_round: contentRound } = detail.request
  // Corriger les prix ne change rien à l'avis du médecin-chef, qui ne porte que sur les articles.
  const outdated = (a: Approval) => !a.purchase_order_id && a.round < (a.capacity === 'MEDICAL' ? contentRound : round)
  return (
    <section aria-labelledby="decisions" className="space-y-2">
      <h2 id="decisions" className="font-semibold text-(--mod)">Avis et décisions</h2>
      <ul className="space-y-1 text-sm">
        {detail.approvals.map((a) => (
          <li key={a.id}>
            <Badge tone={a.decision === 'APPROVED' ? 'green' : a.decision === 'REFUSED' || a.decision === 'UNFAVORABLE' ? 'red' : 'amber'}>{decisionLabel(a)}</Badge>
            {' '}par {a.decided_by_name ?? '—'} ({CAPACITY_LABELS[a.capacity] ?? a.capacity}) le {formatDayTime(a.decided_at)}{a.amount > 0 && `, pour ${formatFcfa(a.amount)}`}
            {a.purchase_order_id && ' (sur une commande)'}
            {outdated(a) && <span className="text-slate-600"> · avant modification, ne compte plus</span>}
            {a.reason && <div className="text-slate-700">« {a.reason} »</div>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Commandes passées pour cette demande. */
function Orders({ requestId }: { requestId: string }) {
  const orders = useRequestOrders(requestId)
  if (orders.isPending || (orders.isSuccess && orders.data.length === 0)) return null
  return (
    <section aria-labelledby="commandes" className="space-y-1">
      <h2 id="commandes" className="font-semibold text-(--mod)">Commandes</h2>
      {orders.isError ? <ErrorText>{orders.error.message}</ErrorText> : <OrdersTable orders={orders.data} withRequest={false} />}
    </section>
  )
}

/** Détail d'une demande d'achat : articles, décisions, et ce que chacun peut faire. */
export function PurchaseRequestPage() {
  const { requestId = '' } = useParams()
  // Clé : une autre demande (lien « demandes récentes ») repart d'un écran neuf.
  return <RequestScreen key={requestId} requestId={requestId} />
}

function RequestScreen({ requestId }: { requestId: string }) {
  const { user } = useAuth()
  const canRequest = useCan('purchasing.request')
  const pharmacist = useCan('pharmacy.manage_stock')
  const storekeeper = useCan('store.issue')
  const canOrder = useCan('purchasing.order')
  const canView = useCan('purchasing.view')
  const list = canView ? '/achats/demandes' : '/demandes'
  const detail = useRequest(requestId)
  const cancel = useCancelRequest()
  const close = useCloseRequest()
  const [action, setAction] = useState<'cancel' | 'close' | 'price' | null>(null)
  const r = detail.data?.request
  if (!r) {
    return (
      <PurchasingPage title="Achats : demande">
        {detail.isError ? <ErrorText>{detail.error.message}</ErrorText> : <p className="text-slate-600">Chargement…</p>}
        <p className="mt-3"><Link className="text-sm underline" to={list}>← Toutes les demandes</Link></p>
      </PurchasingPage>
    )
  }
  const items = detail.data?.items ?? []
  const mine = r.requested_by === user?.userId
  const team = r.kind === 'HEALTH' && (pharmacist || storekeeper) && canRequest
  const canEdit = EDITABLE_STATUSES.includes(r.status) && canRequest && (r.kind === 'HEALTH' ? team : mine)
  // Commandée : c'est aux achats de clore, plus au demandeur de retirer.
  const canCancel = OPEN_STATUSES.includes(r.status) && (mine || team) && items.every((i) => i.quantity_ordered === 0)
  const canClose = canOrder && r.status === 'APPROVED'
  const allOrdered = items.length > 0 && items.every((i) => i.quantity_left === 0)
  // Même la validation d'un dépassement compte.
  const approvedByMe = r.approvals.some((a) => a.decision === 'APPROVED' && a.decided_by === user?.userId)
  const decides = r.action === 'DECIDE' || r.action === 'REFUSE'
  const lastReturn = r.status === 'CHANGES_REQUESTED' ? detail.data?.approvals.filter((a) => a.decision === 'CHANGES_REQUESTED').at(-1) : undefined
  // Personne ne chiffre sa propre demande.
  const canPrice = canOrder && !mine
  // Dernier avis encore valable : le directeur décide en le connaissant.
  const advice = detail.data?.approvals.filter((a) => a.purchase_order_id === null && ['APPROVED', 'UNFAVORABLE'].includes(a.decision)
    && (a.capacity === 'MEDICAL' ? r.medical && a.round >= r.content_round : !r.medical && a.capacity === 'FINANCE' && a.round === r.round)).at(-1)

  const refusedToSelf = mine && r.requested_by_direction && r.status === 'SUBMITTED' && advice?.decision === 'UNFAVORABLE'
  const progress = refusedToSelf ? 'a reçu un avis défavorable : modifiez-la ou retirez-la' : progressText(r)
  // Un médecin-chef ou un directeur financier n'a pas à donner d'avis sur sa propre demande.
  const skipsAdvice = r.status !== 'CHANGES_REQUESTED' && r.missing[0] === 'DIRECTION' && !advice

  return (
    <PurchasingPage title={`Achats : demande ${r.request_number}`}>
      <div className="max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <RequestStatusBadge status={r.status} mine={mine} />
          {r.priority === 'URGENT' && <Badge tone="red">Urgent</Badge>}
          {progress && <span>La demande {progress}.</span>}
          {r.status === 'APPROVED' && <span>{allOrdered ? 'Tout est commandé.' : 'Le responsable des achats peut passer la commande.'}</span>}
        </div>
        {EDITABLE_STATUSES.includes(r.status) && (
          <p className="text-xs text-slate-600">
            Circuit : prix du responsable des achats, {!skipsAdvice && `avis motivé du ${r.medical ? 'médecin-chef' : 'directeur financier'}, `}puis accord du directeur, quel que soit le montant.
          </p>
        )}
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-slate-600">Catégorie</dt><dd><CategoryBadge medical={r.medical} /></dd></div>
          <div><dt className="text-xs text-slate-600">Service</dt><dd>{r.service_name ?? 'Non précisé'}</dd></div>
          <div><dt className="text-xs text-slate-600">Demandée par</dt><dd>{r.requested_by_name}, {formatDayTime(r.requested_at)}</dd></div>
          <div><dt className="text-xs text-slate-600">Souhaité pour le</dt><dd>{r.needed_by ? formatDate(r.needed_by) : 'Pas de date'}</dd></div>
          <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Pourquoi cette demande</dt><dd>{r.reason}</dd></div>
          {r.priced_at && (
            <div className="sm:col-span-4"><dt className="text-xs text-slate-600">Prix indiqués par</dt><dd>{r.priced_by_name ?? '—'}, {formatDayTime(r.priced_at)}</dd></div>
          )}
          {r.ended_at && r.end_reason && (
            <div className="sm:col-span-4">
              <dt className="text-xs text-slate-600">{REQUEST_STATUS_LABELS[r.status]} par {r.ended_by_name ?? '—'}, {formatDayTime(r.ended_at)}</dt>
              <dd>{r.end_reason}</dd>
            </div>
          )}
        </dl>

        {r.status === 'CHANGES_REQUESTED' && canEdit && (
          <p role="status" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <strong>{lastReturn?.decided_by_name ?? 'La personne qui l’étudie'} vous a renvoyé cette demande</strong>{lastReturn?.reason && ` : « ${lastReturn.reason} »`}. Modifiez-la pour la renvoyer, ou retirez-la.
          </p>
        )}
        {canClose && allOrdered && (
          <p role="status" className="rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">
            Tout a été commandé. Pensez à clore cette demande quand il n’y a plus rien à attendre.
          </p>
        )}

        <Items detail={detail.data as RequestDetail} />
        <Decisions detail={detail.data as RequestDetail} />
        {canPrice && (r.status === 'TO_PRICE' || (r.status === 'SUBMITTED' && action === 'price')) && (
          <PricingPanel request={r} items={items} partlyApproved={advice?.capacity === 'FINANCE'} onDone={() => setAction(null)} />
        )}
        {canView && (
          <QuotesSection requestId={r.id} kind={r.kind as PurchaseKind} open={['TO_PRICE', 'SUBMITTED', 'APPROVED'].includes(r.status)}
            ordered={items.some((i) => i.quantity_ordered > 0)} />
        )}
        <Orders requestId={r.id} />
        {r.action === 'ADVISE' && <AdvicePanel request={r} />}
        {decides && <DecisionPanel request={r} own={mine} unfavorable={advice?.decision === 'UNFAVORABLE'} />}

        {canClose && approvedByMe && !allOrdered && <p className="text-sm text-slate-700">Vous avez donné un avis ou un accord sur cette demande : une autre personne passera la commande.</p>}
        {action === null && (canEdit || canCancel || canClose || (canPrice && r.status === 'SUBMITTED')) && (
          <div className="flex flex-wrap items-center gap-2">
            {canClose && !allOrdered && !approvedByMe && (
              <Link to={`/achats/demandes/${r.id}/commander`} className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white">
                Passer une commande
              </Link>
            )}
            {canEdit && (
              <Link to={`/achats/demandes/${r.id}/modifier`} className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 text-sm font-medium text-white">
                Modifier la demande
              </Link>
            )}
            {canPrice && r.status === 'SUBMITTED' && <Button variant="outline" onClick={() => setAction('price')}>Corriger les prix…</Button>}
            {canCancel && <Button variant="outline" onClick={() => { cancel.reset(); setAction('cancel') }}>Retirer la demande…</Button>}
            {canClose && <Button variant="outline" onClick={() => { close.reset(); setAction('close') }}>Clore la demande…</Button>}
            {canEdit && r.priced_at && (
              <span className="text-xs text-slate-600">
                La modifier la renvoie au responsable des achats, qui indiquera de nouveau les prix{advice && ', et annule l’avis déjà donné'}.
              </span>
            )}
            {canEdit && !r.priced_at && advice && <span className="text-xs text-slate-600">La modifier annule l’avis déjà donné.</span>}
          </div>
        )}
        {action === 'cancel' && (
          <ReasonForm title="Retirer la demande" label="Pourquoi la retirer" placeholder="ex. demande faite en double" submitLabel="Retirer la demande"
            missing="Indiquez pourquoi vous retirez cette demande."
            warning="C’est définitif : pour la reprendre, il faudra faire une nouvelle demande."
            action={{ mutateAsync: (reason) => cancel.mutateAsync({ id: r.id, reason }), isPending: cancel.isPending, error: cancel.error }}
            onDone={() => setAction(null)} />
        )}
        {action === 'close' && (
          <ReasonForm title="Clore la demande" label="Motif de la clôture" placeholder="ex. tout est reçu, le reste n’est plus nécessaire" submitLabel="Clore la demande"
            missing="Indiquez le motif de la clôture."
            warning="C’est définitif : ce qui n’est pas encore commandé ne le sera plus. Les commandes déjà passées continuent."
            action={{ mutateAsync: (reason) => close.mutateAsync({ id: r.id, reason }), isPending: close.isPending, error: close.error }}
            onDone={() => setAction(null)} />
        )}
        <p><Link className="text-sm underline" to={list}>← Toutes les demandes</Link></p>
      </div>
    </PurchasingPage>
  )
}
