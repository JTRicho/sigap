import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { todayIso } from '@/core/format/dates'
import { useRequests as usePharmacyRequests } from '@/modules/pharmacy/hooks/usePharmacy'
import { addDays } from '@/modules/purchasing/components/purchasingChecks'
import { useRequests as usePurchaseRequests } from '@/modules/purchasing/hooks/usePurchasing'
import { useRequests as useStoreRequests } from '@/modules/store/hooks/useStore'

const REFUSED_DAYS = 7

/** Accueil du demandeur : ses demandes renvoyées à corriger et ses refus récents. Rien à dire : rien n'est affiché. */
export function MyRequestsNews({ facilityId, userId }: { facilityId: string; userId: string }) {
  const toStore = useCan('store.request') ? facilityId : ''
  const toPharmacy = useCan('pharmacy.request') ? facilityId : ''
  const toPurchasing = useCan('purchasing.request') ? facilityId : ''
  const since = addDays(todayIso(), -REFUSED_DAYS)
  const refusedByStore = useStoreRequests(toStore, false, since, userId)
  const lists = [
    { base: '/pharmacie/demandes', open: usePharmacyRequests(toPharmacy, true, since, userId), ended: usePharmacyRequests(toPharmacy, false, since, userId) },
    { base: '/achats/demandes', open: usePurchaseRequests(toPurchasing, 'OPEN', since, userId), ended: usePurchaseRequests(toPurchasing, 'ENDED', since, userId) },
  ]
  const news = [
    ...(refusedByStore.data ?? []).filter((r) => r.status === 'REFUSED' || (r.status === 'CLOSED' && r.ended_by !== userId)).map((r) => ({
      to: `/magasin/demandes/${r.id}`, number: r.request_number,
      text: r.status === 'REFUSED' ? 'non servie par le magasin, le motif est dans la demande' : 'close par le magasin sans remettre le reste',
    })),
    ...lists.flatMap(({ base, open, ended }) => [
    ...(open.data ?? []).filter((r) => r.status === 'CHANGES_REQUESTED').map((r) => ({ to: `${base}/${r.id}`, number: r.request_number, text: 'à corriger puis à renvoyer' })),
    ...(ended.data ?? []).filter((r) => r.status === 'REFUSED').map((r) => ({ to: `${base}/${r.id}`, number: r.request_number, text: 'refusée, le motif est dans la demande' })),
    ]),
  ]
  if (news.length === 0) return null
  return (
    <section aria-labelledby="nouvelles-demandes" className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <h3 id="nouvelles-demandes" className="font-semibold">Vos demandes</h3>
      <ul className="mt-1 space-y-1">
        {news.map((n) => <li key={n.to}><Link className="font-medium underline" to={n.to}>{n.number}</Link> : {n.text}</li>)}
      </ul>
    </section>
  )
}
