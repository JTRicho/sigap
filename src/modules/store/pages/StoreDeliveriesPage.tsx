import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Badge } from '@/modules/pharmacy/components/Parts'
import { formatQty } from '@/modules/pharmacy/components/pharmacyDisplay'
import { CategoryBadge, ErrorText } from '@/modules/purchasing/components/Parts'
import { DeliveryNoted, StorePage } from '../components/Parts'
import { unitsText } from '../components/storeChecks'
import { useDeliveries } from '../hooks/useStore'
import type { StoreDelivery } from '../types'

function Expected({ delivery: d, today, canReceive }: { delivery: StoreDelivery; today: string; canReceive: boolean }) {
  return (
    <li className="space-y-1 rounded-sm border border-slate-200 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <strong>{d.supplier_name}</strong>, commande {d.order_number} <CategoryBadge medical={d.medical} />
          {d.expected_on && d.expected_on < today && <> <Badge tone="amber">En retard</Badge></>}
        </p>
        {d.can_receive && (
          <Link to={`/magasin/livraisons/${d.order_id}`} aria-label={`Noter la livraison de ${d.order_number}`}
            className="inline-flex min-h-9 items-center rounded-sm bg-(--mod) px-3 py-2 font-medium text-white">Noter la livraison</Link>
        )}
      </div>
      <p className="text-xs text-slate-600">
        {d.expected_on ? `Prévue le ${formatDate(d.expected_on)}` : 'Pas de date prévue'}, commandée le {formatDate(d.order_date)}.
        {' '}Demandée par {d.requester_name}{d.service_name && ` pour ${d.service_name}`}.
      </p>
      <ul className="list-disc pl-5">
        {d.items.filter((i) => i.units_left > 0).map((i) => (
          <li key={i.order_item_id}>
            {i.description} : {i.units_received > 0 && 'reste '}{unitsText(i.units_left, i)}{i.units_received > 0 && ` sur ${formatQty(i.quantity_ordered, i.unit_label)}`}
            {!i.store_item_id && <span className="text-slate-600"> (pas tenu en stock)</span>}
          </li>
        ))}
      </ul>
      {canReceive && !d.can_receive && <p className="text-xs text-slate-700">Vous avez préparé cette commande ou indiqué ses prix : une autre personne notera la livraison.</p>}
    </li>
  )
}

/** Commandes signées que les fournisseurs doivent livrer au magasin. Aucun prix. */
export function StoreDeliveriesPage() {
  const { user } = useAuth()
  const canReceive = useCan('store.receive')
  const list = useDeliveries(user?.facilityId ?? '')
  const today = todayIso()
  return (
    <StorePage title="livraisons attendues">
      <div className="max-w-4xl space-y-4">
        <DeliveryNoted />
        <p className="text-xs text-slate-600">
          Toutes les commandes arrivent au magasin. Ce qui est tenu en stock y entre à la livraison.
          {canReceive && <> Le matériel déjà noté et les refus se retrouvent dans <Link className="underline" to="/achats/livraisons">les livraisons de matériel</Link>.</>}
        </p>
        {list.isPending ? <p className="text-slate-600">Chargement…</p>
          : list.isError ? <ErrorText>{list.error.message}</ErrorText>
            : list.data.length === 0 ? <p className="text-sm text-slate-600">Aucune livraison attendue.</p>
              : <ul className="space-y-2">{list.data.map((d) => <Expected key={d.order_id} delivery={d} today={today} canReceive={canReceive} />)}</ul>}
      </div>
    </StorePage>
  )
}
