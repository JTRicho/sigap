import { Link, useLocation } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { usePatientRequests } from '../hooks/usePharmacy'
import type { PharmacyRequest } from '../types'
import { RequestStatusBadge, UrgentBadge } from './Parts'

interface Props {
  patientId: string
  deceased: boolean
  /** Rattache la demande (et filtre la liste) : intervention ou accouchement. */
  surgeryId?: string
  deliveryId?: string
  /** Faux : pas de nouvelle demande depuis cet encadré (intervention close…). */
  canRequestHere?: boolean
}

/** Chemin d'une nouvelle demande pour ce patient, avec le retour à l'écran courant. */
function requestPath(patientId: string, here: string, surgeryId?: string, deliveryId?: string): string {
  const p = new URLSearchParams({ patient: patientId })
  if (surgeryId) p.set('intervention', surgeryId)
  if (deliveryId) p.set('accouchement', deliveryId)
  p.set('retour', here)
  return `/pharmacie/demandes/nouvelle?${p.toString()}`
}

/**
 * Encadré « Pharmacie » : demandes de produits faites pour ce patient et bouton pour en faire une.
 * Visible de qui demande à la pharmacie ou la suit ; un demandeur ne voit que ses demandes.
 */
export function PharmacyRequestsCard({ patientId, deceased, surgeryId, deliveryId, canRequestHere = true }: Props) {
  const canRequest = useCan('pharmacy.request')
  const canView = useCan('pharmacy.view')
  const canDispense = useCan('pharmacy.dispense')
  const visible = canRequest || canView || canDispense
  const location = useLocation()
  const list = usePatientRequests(patientId, visible)
  if (!visible) return null
  const here = `${location.pathname}${location.search}`
  const matches = (r: PharmacyRequest) => (surgeryId ? r.surgery_id === surgeryId : deliveryId ? r.delivery_id === deliveryId : true)
  const all = (list.data ?? []).filter(matches)
  const shown = all.slice(0, 10)
  const id = `pharmacy-card-${patientId}`
  return (
    <section aria-labelledby={id} className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={id} className="text-base font-semibold text-slate-800">Pharmacie</h3>
        {canRequest && !deceased && canRequestHere && (
          <Link to={requestPath(patientId, here, surgeryId, deliveryId)} className="ml-auto text-sm text-(--mod) underline">
            Demander des produits
          </Link>
        )}
      </div>
      {list.isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : list.isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{list.error.message}</p>
      ) : shown.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucune demande à la pharmacie{canRequest && !canView && !canDispense ? ' de votre part' : ''}.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <Link to={`/pharmacie/demandes/${r.id}`} className="font-mono text-(--mod) underline">{r.request_number}</Link>
              <span className="text-slate-600">{formatDayTime(r.requested_at)}</span>
              {r.priority === 'URGENT' && <UrgentBadge />}
              <span className="text-slate-700">{r.reason}</span>
              <span className="ml-auto"><RequestStatusBadge status={r.status} /></span>
            </li>
          ))}
          {all.length > shown.length && <li className="py-1.5 text-xs text-slate-600">Les 10 plus récentes sont affichées.</li>}
        </ul>
      )}
    </section>
  )
}
