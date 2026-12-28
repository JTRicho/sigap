import { useState } from 'react'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { SelectField } from '@/core/ui/SelectField'
import { TextField } from '@/core/ui/TextField'
import { OrdersTable } from '../components/OrderParts'
import { awaitsMe } from '../components/orderChecks'
import { ErrorText, PurchasingPage, ViewSwitch } from '../components/Parts'
import { addDays, fold } from '../components/purchasingChecks'
import { useOrders } from '../hooks/useOrders'
import { ORDERS_LIMIT } from '../services/ordersService'
import type { OrderView } from '../types'

const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
]

const EMPTY: Record<OrderView, string> = {
  TO_DECIDE: 'Aucune commande ne vous attend.',
  OPEN: 'Aucune commande en cours : tout est reçu.',
  ALL: 'Aucune commande passée sur cette période.',
}

/** Bons de commande : ceux à accepter ou à signer, ceux qu'on attend, et tous les autres par période. */
export function PurchaseOrdersPage() {
  const { user } = useAuth()
  const signs = useCan('purchasing.sign_order')
  const direction = useCan('purchasing.approve_high')
  const canOrder = useCan('purchasing.order')
  const decider = signs || direction
  const [view, setView] = useState<OrderView>(decider ? 'TO_DECIDE' : 'OPEN')
  const [days, setDays] = useState('30')
  const list = useOrders(user?.facilityId ?? '', view, addDays(todayIso(), -Number(days || 30)))
  const [search, setSearch] = useState('')
  const q = fold(search.trim())
  const shown = view === 'TO_DECIDE' ? list.data?.filter(awaitsMe) : list.data
  const rows = shown?.filter((o) => !q || fold(`${o.order_number} ${o.supplier_name} ${o.request_number} ${o.request_reason}`).includes(q))

  return (
    <PurchasingPage title="Achats : commandes">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <ViewSwitch label="Commandes à afficher" value={view} onChange={setView} options={[
            ...(decider ? [{ value: 'TO_DECIDE' as const, label: signs ? 'À signer' : 'Dépassements à accepter' }] : []),
            { value: 'OPEN', label: 'En cours' },
            { value: 'ALL', label: 'Toutes' },
          ]} />
          {view === 'ALL' && <SelectField label="Préparées depuis" className="w-56" value={days} options={PERIODS} onChange={(e) => setDays(e.target.value)} />}
          <TextField label="Chercher" type="search" className="w-64" value={search} placeholder="n° BC, fournisseur, demande" onChange={(e) => setSearch(e.target.value)} />
        </div>
        {canOrder && <p className="text-xs text-slate-600">Une commande se prépare depuis une demande approuvée : ouvrez la demande, puis « Préparer une commande ». Le directeur financier signe le bon avant qu’il parte.</p>}
        {list.isPending ? <p className="text-slate-600">Chargement…</p>
          : list.isError ? <ErrorText>{list.error.message}</ErrorText>
            : !rows || rows.length === 0 ? <p className="text-slate-600">{q ? 'Aucune commande trouvée dans cette liste.' : EMPTY[view]}</p>
              : <OrdersTable orders={rows} />}
        {(list.data?.length ?? 0) >= ORDERS_LIMIT && (
          <p className="text-xs text-slate-600">Seules {ORDERS_LIMIT} commandes ont été lues{view === 'ALL' ? ' : réduisez la période' : ''}.</p>
        )}
      </div>
    </PurchasingPage>
  )
}
