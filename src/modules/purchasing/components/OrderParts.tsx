import { Link } from 'react-router'
import { formatDate, todayIso } from '@/core/format/dates'
import type { PurchaseOrder } from '../types'
import { isLate, isPending } from './orderChecks'
import { Badge, CategoryBadge } from './Parts'
import { orderAwaitingText } from './purchasingChecks'
import { formatFcfa } from './purchasingDisplay'

type State = Pick<PurchaseOrder, 'status' | 'delivery' | 'correctable' | 'expected_on'>

/** Où en est la commande, livraison comprise. */
export function OrderStatusBadge({ order }: { order: State }) {
  if (order.status === 'TO_APPROVE') return <Badge tone="amber">Dépassement à accepter</Badge>
  if (order.status === 'TO_SIGN') return <Badge tone="amber">À signer</Badge>
  if (order.status === 'REFUSED') return <Badge tone="red">Refusée</Badge>
  if (order.status === 'CANCELLED') return <Badge tone="slate">Annulée</Badge>
  if (order.delivery === 'COMPLETE') return <Badge tone="green">Reçue</Badge>
  if (order.status === 'CLOSED') return <Badge tone={order.correctable ? 'amber' : 'slate'}>{order.correctable ? 'Arrêtée, réception à ressaisir' : 'Arrêtée, reste annulé'}</Badge>
  return (
    <>
      <Badge tone="green">{order.delivery === 'PARTIAL' ? 'Reçue en partie' : 'Commandée'}</Badge>
      {isLate(order, todayIso()) && <> <Badge tone="amber">En retard</Badge></>}
    </>
  )
}

export function OrdersTable({ orders, withRequest = true }: { orders: PurchaseOrder[]; withRequest?: boolean }) {
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-600">
          <th className="py-2 pr-3 font-medium">N°</th>
          <th className="py-2 pr-3 font-medium">Préparée le</th>
          <th className="py-2 pr-3 font-medium">Fournisseur</th>
          {withRequest && <th className="py-2 pr-3 font-medium">Pour quoi</th>}
          <th className="py-2 pr-3 font-medium">Livraison prévue</th>
          <th className="py-2 pr-3 text-right font-medium">Total, taxes comprises</th>
          <th className="py-2 font-medium">État</th>
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => (
          <tr key={o.id} className="border-b border-slate-100 align-top">
            <td className="py-1.5 pr-3 whitespace-nowrap"><Link className="font-medium text-(--mod) underline" to={`/achats/commandes/${o.id}`}>{o.order_number}</Link></td>
            <td className="py-1.5 pr-3">{formatDate(o.order_date)}<div className="text-xs text-slate-600">{o.ordered_by_name}</div></td>
            <td className="py-1.5 pr-3">{o.supplier_name}</td>
            {withRequest && <td className="py-1.5 pr-3">{o.request_reason}<div className="text-xs text-slate-600"><CategoryBadge medical={o.medical} /> {o.request_number}, {o.requested_by_name}</div></td>}
            <td className="py-1.5 pr-3">{o.expected_on ? formatDate(o.expected_on) : 'Pas de date'}</td>
            <td className="py-1.5 pr-3 text-right whitespace-nowrap">{formatFcfa(o.total_amount)}</td>
            <td className="py-1.5">
              <OrderStatusBadge order={o} />
              {isPending(o) && <div className="text-xs text-slate-600">attend {orderAwaitingText(o)}</div>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
