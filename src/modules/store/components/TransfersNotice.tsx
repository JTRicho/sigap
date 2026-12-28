import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { useTransfers } from '../hooks/useStore'

/** Envois du magasin que la pharmacie doit encore contrôler. Rien en route : rien n'est affiché. */
export function TransfersNotice({ facilityId }: { facilityId: string }) {
  const pharmacist = useCan('pharmacy.receive')
  const transfers = useTransfers(facilityId)
  if (transfers.isError) return <p role="alert" className="text-sm text-red-800">Envois du magasin : {transfers.error.message}</p>
  if (!transfers.data?.length) return null
  return (
    <section aria-labelledby="envois" className="space-y-1 rounded-sm border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <h2 id="envois" className="font-semibold">{pharmacist ? 'Envois du magasin à contrôler' : 'Envois que la pharmacie n’a pas encore contrôlés'}</h2>
      <ul className="space-y-1">
        {transfers.data.map((h) => (
          <li key={h.id}>
            {h.handover_number}, demande {h.request_number}, envoyé le {formatDayTime(h.handed_at)} par {h.handed_by_name ?? '—'}{' '}
            <Link className="font-medium underline" to={`/magasin/demandes/${h.store_request_id}`} aria-label={`Ouvrir l’envoi ${h.handover_number}`}>{pharmacist ? 'Contrôler' : 'Ouvrir'}</Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
