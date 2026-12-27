import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatFullDayTime } from '@/core/format/dates'
import { usePatientLabOrders } from '../hooks/useLab'
import type { LabOrder, LabOrderItem, LabOrderStatus, LabOrigin, LabPriority, LabResultFlag } from '../types'
import { ITEM_STATUS_LABELS, PATIENT_ORDERS_LIMIT } from './labDisplay'
import { labExternalPath, labOrderPath, labReportPath, labRequestPath } from './labPaths'
import { FLAG_LABELS, formatBounds, formatNumber, isCritical } from './labResults'
import { OrderStatusBadge, PriorityBadge } from './Parts'

function matchesOrigin(o: LabOrder, origin: LabOrigin): boolean {
  if (origin.consultationId) return o.consultation_id === origin.consultationId
  if (origin.antenatalVisitId) return o.antenatal_visit_id === origin.antenatalVisitId
  if (origin.surgeryId) return o.surgery_id === origin.surgeryId
  return true
}

/** Un examen et ses résultats validés ; ce qui sort des normes est en gras, avec la norme. */
function ItemResults({ item }: { item: LabOrderItem }) {
  if (item.results.length === 0) {
    return (
      <li className="text-slate-700">
        {item.test_name} : {ITEM_STATUS_LABELS[item.status].toLowerCase()}{item.not_done_reason ? ` (${item.not_done_reason})` : ''}
      </li>
    )
  }
  return (
    <li>
      <p className="font-medium text-slate-800">{item.test_name}</p>
      <ul className="grid gap-x-6 pl-3 sm:grid-cols-2">
        {item.results.map((r) => {
          const flagged = r.flag !== null && r.flag !== 'NORMAL'
          const norm = r.reference_text ?? formatBounds(r.reference_low, r.reference_high)
          return (
            <li key={r.name} className={flagged ? `font-semibold ${isCritical(r.flag) ? 'text-red-800' : 'text-amber-900'}` : 'text-slate-700'}>
              {r.name} : {r.value_numeric !== null ? formatNumber(r.value_numeric) : r.value_text}{r.unit ? ` ${r.unit}` : ''}
              {r.flag === null && ' (pas de norme pour ce patient)'}
              {flagged && ` (${FLAG_LABELS[r.flag as LabResultFlag].toLowerCase()}${norm ? `, norme ${norm}` : ''})`}
            </li>
          )
        })}
      </ul>
    </li>
  )
}

interface Props {
  patientId: string
  deceased: boolean
  /** Rattache la demande (et filtre la liste) : consultation, CPN ou intervention. */
  origin?: LabOrigin
  /** Demandes à montrer (par défaut : celles de l'origine, ou toutes). */
  filter?: (order: LabOrder) => boolean
  /** Faux : pas de nouvelle demande depuis cet encadré (intervention annulée, pas de CPN…). */
  canRequestHere?: boolean
  /** Phrase sous le titre (ex. à quelle CPN la demande sera rattachée). */
  note?: string
  title?: string
  /** Vrai dans le dossier du patient : les résultats validés se lisent sans ouvrir la demande. */
  showResults?: boolean
}

/**
 * Encadré « Laboratoire » : demandes d'examens du patient (ou de l'origine donnée) et bouton
 * « Demander des examens ». Visible avec le droit de voir les examens.
 */
export function LabOrdersCard({ patientId, deceased, origin = {}, filter, canRequestHere = true, note, title = 'Laboratoire', showResults = false }: Props) {
  const [all, setAll] = useState(false)
  const canView = useCan('lab.view')
  const canRequest = useCan('lab.request')
  const canExternal = useCan('lab.request_external')
  const location = useLocation()
  const { data, isPending, isError, error } = usePatientLabOrders(patientId, canView)
  const here = `${location.pathname}${location.search}`
  // Ordonnance extérieure : seulement depuis le dossier du patient (pas depuis une consultation, une CPN…).
  const showExternal = canExternal && !deceased && !origin.consultationId && !origin.antenatalVisitId && !origin.surgeryId && !filter
  if (!canView) {
    if (!showExternal) return null
    return (
      <section aria-labelledby={`lab-card-${patientId}`} className="rounded-sm border border-slate-200 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={`lab-card-${patientId}`} className="text-base font-semibold text-slate-800">{title}</h3>
          <Link to={labExternalPath(patientId, here)} className="ml-auto text-sm text-(--mod) underline">Examens sur ordonnance extérieure</Link>
        </div>
        <p className="text-xs text-slate-600">Patient venu seulement pour des examens, avec l’ordonnance d’un autre médecin.</p>
      </section>
    )
  }
  const matching = (data ?? []).filter((o) => (filter ? filter(o) : matchesOrigin(o, origin)))
  const orders = all ? matching : matching.slice(0, 10)
  return (
    <section aria-labelledby={`lab-card-${patientId}`} className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`lab-card-${patientId}`} className="text-base font-semibold text-slate-800">{title}</h3>
        {canRequest && !deceased && canRequestHere && (
          <Link to={labRequestPath(patientId, origin, here)} className="ml-auto text-sm text-(--mod) underline">
            Demander des examens
          </Link>
        )}
        {showExternal && (
          <Link to={labExternalPath(patientId, here)} className={`${canRequest && canRequestHere ? '' : 'ml-auto '}text-sm text-(--mod) underline`}>
            Examens sur ordonnance extérieure
          </Link>
        )}
      </div>
      {note && canRequest && !deceased && canRequestHere && <p className="text-xs text-slate-600">{note}</p>}
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : orders.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucune demande d’examens.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {orders.map((o) => (
            <li key={o.id} className="py-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={labOrderPath(o.id, here)} className="font-mono text-(--mod) underline">{o.order_number}</Link>
                <span className="text-slate-600">{formatFullDayTime(o.requested_at)}</span>
                <PriorityBadge priority={o.priority as LabPriority} />
                {o.critical && <span className="rounded-sm bg-red-700 px-1.5 py-0.5 text-xs font-semibold text-white">Valeur critique</span>}
                {(o.status === 'PARTIAL' || o.status === 'COMPLETED') && !o.results_seen_at && (
                  <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">Résultats à voir</span>
                )}
                <span className="ml-auto"><OrderStatusBadge status={o.status as LabOrderStatus} /></span>
              </div>
              {showResults && o.status !== 'CANCELLED' ? (
                <>
                  <ul className="mt-1 space-y-1">{o.items.map((i) => <ItemResults key={i.id} item={i} />)}</ul>
                  {o.items.some((i) => i.status === 'VALIDATED') && (
                    <Link to={labReportPath(o.id, here)} className="text-(--mod) underline">Compte rendu à imprimer</Link>
                  )}
                </>
              ) : (
                <p className="text-slate-700">{o.items.map((i) => i.test_name).join(', ')}</p>
              )}
            </li>
          ))}
          {matching.length > orders.length && (
            <li className="py-1.5 text-xs text-slate-600">
              <button type="button" className="min-h-6 text-sm text-(--mod) underline" onClick={() => setAll(true)}>
                Voir aussi les {matching.length - orders.length} plus anciennes
              </button>
            </li>
          )}
          {matching.length === orders.length && data.length >= PATIENT_ORDERS_LIMIT && (
            <li className="py-1.5 text-xs text-slate-600">Seules les {PATIENT_ORDERS_LIMIT} dernières demandes du patient sont affichées.</li>
          )}
        </ul>
      )}
    </section>
  )
}
