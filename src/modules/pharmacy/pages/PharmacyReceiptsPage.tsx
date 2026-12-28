import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, todayIso } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { SelectField } from '@/core/ui/SelectField'
import { awaitsDelivery } from '@/modules/purchasing/components/orderChecks'
import { useOpenOrders } from '@/modules/purchasing/hooks/useOrders'
import { TransfersNotice } from '@/modules/store/components/TransfersNotice'
import { Badge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { addDays } from '../components/pharmacyChecks'
import { useReceipts } from '../hooks/usePharmacy'
import { RECEIPTS_LIMIT } from '../services/pharmacyService'

const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '3 derniers mois' },
  { value: '365', label: '12 derniers mois' },
]

/** Bons de commande de produits de santé pas encore entièrement livrés. */
function AwaitedOrders({ facilityId, userId }: { facilityId: string; userId: string }) {
  const open = useOpenOrders(facilityId, 'HEALTH')
  if (open.isError) return <p role="alert" className="text-sm text-red-800">Commandes attendues : {open.error.message}</p>
  const orders = open.data?.filter(awaitsDelivery) ?? []
  if (orders.length === 0) return null
  return (
    <section aria-labelledby="attendues" className="space-y-1 rounded-sm border border-slate-300 bg-slate-50 p-3 text-sm">
      <h2 id="attendues" className="font-semibold text-(--mod)">Commandes attendues</h2>
      <ul className="space-y-1">
        {orders.map((o) => (
          <li key={o.id}>
            {o.order_number}, {o.supplier_name}{o.expected_on ? `, prévue le ${formatDate(o.expected_on)}` : ''}{o.delivery === 'PARTIAL' && ', déjà reçue en partie'}{' '}
            {o.ordered_by !== userId && <Link className="font-medium text-(--mod) underline" to={`/pharmacie/receptions/nouvelle?commande=${o.id}`} aria-label={`Recevoir la commande ${o.order_number}`}>Recevoir</Link>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Livraisons reçues par la pharmacie de l'établissement, les plus récentes d'abord. */
export function PharmacyReceiptsPage() {
  const { user } = useAuth()
  const canReceive = useCan('pharmacy.receive')
  const navigate = useNavigate()
  const [days, setDays] = useState('30')
  const since = addDays(todayIso(), -Number(days))
  const list = useReceipts(user?.facilityId ?? '', since)

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : réceptions">
      <PharmacyNav />
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          {canReceive && <Button variant="module" icon="plus" onClick={() => navigate('/pharmacie/receptions/nouvelle')}>Nouvelle réception</Button>}
          <SelectField label="Période" className="w-56" value={days} options={PERIODS} onChange={(e) => setDays(e.target.value)} />
        </div>
        {canReceive && <TransfersNotice facilityId={user?.facilityId ?? ''} />}
        {canReceive && <AwaitedOrders facilityId={user?.facilityId ?? ''} userId={user?.userId ?? ''} />}
        {list.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : list.isError ? (
          <p role="alert" className="text-red-800">{list.error.message}</p>
        ) : list.data.length === 0 ? (
          <p className="text-slate-600">Aucune réception sur cette période.</p>
        ) : (
          <>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3 font-medium">N°</th>
                  <th className="py-2 pr-3 font-medium">Reçu le</th>
                  <th className="py-2 pr-3 font-medium">Fournisseur</th>
                  <th className="py-2 pr-3 font-medium">Pièces</th>
                  <th className="py-2 pr-3 font-medium">Reçu par</th>
                  <th className="py-2 font-medium">État</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3"><Link className="font-medium text-(--mod) underline" to={`/pharmacie/receptions/${r.id}`}>{r.receipt_number}</Link></td>
                    <td className="py-1.5 pr-3">{formatDate(r.received_on)}</td>
                    <td className="py-1.5 pr-3">{r.supplier_name ?? '—'}</td>
                    <td className="py-1.5 pr-3">
                      {[r.invoice_number && `Facture ${r.invoice_number}`, r.delivery_note_number && `BL ${r.delivery_note_number}`].filter(Boolean).join(' · ')}
                    </td>
                    <td className="py-1.5 pr-3">{r.received_by_name ?? '—'}</td>
                    <td className="py-1.5">{r.cancelled_at ? <Badge tone="red">Annulée</Badge> : <Badge tone="green">Enregistrée</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.data.length >= RECEIPTS_LIMIT && (
              <p className="text-xs text-slate-600">Seules les {RECEIPTS_LIMIT} réceptions les plus récentes sont affichées : réduisez la période.</p>
            )}
          </>
        )}
      </div>
    </ModulePage>
  )
}
