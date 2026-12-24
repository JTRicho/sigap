import { Link, useLocation } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { PriorityBadge } from '@/modules/laboratory/components/Parts'
import { usePatientImagingOrders } from '../hooks/useImaging'
import type { ImagingOrder, ImagingOrderStatus, ImagingOrigin, ImagingPriority } from '../types'
import { examLabel } from './imagingDisplay'
import { imagingExternalPath, imagingOrderPath, imagingRequestPath } from './imagingPaths'
import { OrderStatusBadge } from './OrderStatusBadge'
import { isRetracted, isToRead } from './seenRules'

function matchesOrigin(o: ImagingOrder, origin: ImagingOrigin): boolean {
  if (origin.consultationId) return o.consultation_id === origin.consultationId
  if (origin.antenatalVisitId) return o.antenatal_visit_id === origin.antenatalVisitId
  if (origin.surgeryId) return o.surgery_id === origin.surgeryId
  return true
}

interface Props {
  patientId: string
  deceased: boolean
  /** Rattache la demande (et filtre la liste) : consultation, CPN ou intervention. */
  origin?: ImagingOrigin
  /** Demandes à montrer (par défaut : celles de l'origine, ou toutes). */
  filter?: (order: ImagingOrder) => boolean
  /** Faux : pas de nouvelle demande depuis cet encadré (intervention annulée, pas de CPN…). */
  canRequestHere?: boolean
  /** Précision sous le titre (ex. à quelle CPN la demande sera rattachée). */
  note?: string
  title?: string
}

/**
 * Encadré « Radiologie » : demandes d'imagerie du patient (ou de l'origine donnée) et bouton pour
 * en demander une. L'accueil, qui ne lit pas les demandes, n'y trouve que l'ordonnance extérieure.
 */
export function ImagingOrdersCard({ patientId, deceased, origin = {}, filter, canRequestHere = true, note, title = 'Radiologie' }: Props) {
  const canView = useCan('imaging.view')
  const canRequest = useCan('imaging.request') && !deceased && canRequestHere
  const canExternal = useCan('imaging.request_external')
  const location = useLocation()
  const { data, isPending, isError, error } = usePatientImagingOrders(patientId, canView)
  const here = `${location.pathname}${location.search}`
  // Ordonnance extérieure : seulement depuis le dossier du patient.
  const showExternal = canExternal && !deceased && !filter && Object.values(origin).every((v) => !v)
  if (!canView && !showExternal) return null
  const matching = (data ?? []).filter((o) => (filter ? filter(o) : matchesOrigin(o, origin)))
  const orders = matching.slice(0, 10)
  return (
    <section aria-labelledby={`imaging-card-${patientId}`} className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`imaging-card-${patientId}`} className="mr-auto text-base font-semibold text-slate-800">{title}</h3>
        {canRequest && (
          <Link to={imagingRequestPath(patientId, origin, here)} className="text-sm text-(--mod) underline">Demander une radio ou une échographie</Link>
        )}
        {showExternal && (
          <Link to={imagingExternalPath(patientId, here)} className="text-sm text-(--mod) underline">Radiologie sur ordonnance extérieure</Link>
        )}
      </div>
      {note && canRequest && <p className="text-xs text-slate-600">{note}</p>}
      {!canView ? (
        <p className="text-xs text-slate-600">Patient venu seulement pour une radio, une échographie ou un scanner, avec l’ordonnance d’un autre médecin.</p>
      ) : isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : orders.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucune demande de radiologie.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {orders.map((o) => (
            <li key={o.id} className="py-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={imagingOrderPath(o.id, here)} className="font-mono text-(--mod) underline">{o.order_number}</Link>
                <span className="text-slate-600">{formatDayTime(o.requested_at)}</span>
                <PriorityBadge priority={o.priority as ImagingPriority} />
                {o.items.some((i) => i.critical) && (
                  <span className="rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Résultat grave</span>
                )}
                {o.items.some(isRetracted) && o.status !== 'CANCELLED' && (
                  <span className="rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Compte rendu annulé</span>
                )}
                {isToRead(o, o.items) && (
                  <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">Compte rendu à voir</span>
                )}
                <span className="ml-auto"><OrderStatusBadge status={o.status as ImagingOrderStatus} /></span>
              </div>
              <p className="text-slate-700">{o.items.map((i) => examLabel(i.exam_name, i.side)).join(' ; ')}</p>
            </li>
          ))}
          {matching.length > orders.length && (
            <li className="py-1.5 text-xs text-slate-600">
              Les 10 plus récentes sont affichées ({matching.length - orders.length} plus anciennes).
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
