import { Link, useNavigate } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDate, formatDayTime } from '@/core/format/dates'
import { Button } from '@/core/ui/Button'
import { ModulePage } from '@/core/ui/ModulePage'
import { InventoryStatusBadge } from '../components/Parts'
import { PharmacyNav } from '../components/PharmacyNav'
import { useInventories } from '../hooks/usePharmacy'
import { INVENTORIES_LIMIT } from '../services/pharmacyService'

/** Inventaires de la pharmacie de l'établissement, le plus récent d'abord ; celui en cours en tête. */
export function PharmacyInventoriesPage() {
  const { user } = useAuth()
  const canCount = useCan('pharmacy.inventory')
  const canApprove = useCan('pharmacy.inventory_approve')
  const navigate = useNavigate()
  const list = useInventories(user?.facilityId ?? '')
  const active = list.data?.find((i) => i.status === 'OPEN' || i.status === 'SUBMITTED')

  return (
    <ModulePage color="pharmacy" icon="pill" title="Pharmacie : inventaires">
      <PharmacyNav />
      <div className="space-y-4">
        <p className="max-w-3xl text-sm text-slate-700">
          Le pharmacien compte les lots et justifie chaque écart. Une autre personne (le directeur financier) valide ensuite :
          c’est seulement à ce moment que le stock est corrigé.
        </p>
        {list.isPending ? (
          <p className="text-slate-600">Chargement…</p>
        ) : list.isError ? (
          <p role="alert" className="text-red-800">{list.error.message}</p>
        ) : (
          <>
            {active ? (
              <div className="rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                Inventaire <Link className="font-semibold underline" to={`/pharmacie/inventaires/${active.id}`}>{active.inventory_number}</Link>{' '}
                {active.status === 'OPEN' ? 'en cours de comptage' : 'compté, en attente de validation'}
                {active.status === 'SUBMITTED' && canApprove ? ' : à vous de le vérifier.' : '.'}
                {' '}Un seul inventaire à la fois par établissement.
              </div>
            ) : canCount && (
              <Button variant="module" icon="plus" onClick={() => navigate('/pharmacie/inventaires/nouveau')}>Ouvrir un inventaire</Button>
            )}
            {list.data.length === 0 ? (
              <p className="text-slate-600">Aucun inventaire pour l’instant.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2 pr-3 font-medium">N°</th>
                    <th className="py-2 pr-3 font-medium">Compté le</th>
                    <th className="py-2 pr-3 font-medium">Étendue</th>
                    <th className="py-2 pr-3 font-medium">Ouvert par</th>
                    <th className="py-2 pr-3 font-medium">Validé par</th>
                    <th className="py-2 font-medium">État</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.map((i) => (
                    <tr key={i.id} className="border-b border-slate-100 align-top">
                      <td className="py-1.5 pr-3"><Link className="font-medium text-(--mod) underline" to={`/pharmacie/inventaires/${i.id}`}>{i.inventory_number}</Link></td>
                      <td className="py-1.5 pr-3">{formatDate(i.counted_on)}</td>
                      <td className="py-1.5 pr-3">{i.scope === 'FULL' ? 'Tout le magasin' : 'Produits choisis'}</td>
                      <td className="py-1.5 pr-3">{i.started_by_name ?? '—'}</td>
                      <td className="py-1.5 pr-3">{i.approved_at ? `${i.approved_by_name ?? '—'}, ${formatDayTime(i.approved_at)}` : '—'}</td>
                      <td className="py-1.5"><InventoryStatusBadge status={i.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {list.data.length >= INVENTORIES_LIMIT && (
              <p className="text-xs text-slate-600">Seuls les {INVENTORIES_LIMIT} inventaires les plus récents sont affichés.</p>
            )}
          </>
        )}
      </div>
    </ModulePage>
  )
}
