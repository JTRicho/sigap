import { Link, useLocation } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatTimestampDate } from '@/core/format/dates'
import { usePatientAdmissions } from '../hooks/useHospitalization'
import type { AdmissionOrigin } from '../types'
import { requestPath, stayPath } from './hospitalizationDisplay'
import { StatusBadge } from './Parts'

const CURRENT = ['REQUESTED', 'ADMITTED', 'DISCHARGE_ORDERED']

/** Encadré « Hospitalisation » (fiche patient, intervention, accouchement) : séjours et demande. */
export function PatientHospitalizationsCard({ patientId, deceased, origin }: {
  patientId: string
  deceased: boolean
  origin?: AdmissionOrigin
}) {
  const location = useLocation()
  // Demandée pendant une consultation : on y revient pour la signer.
  const fromConsultation = !!origin?.encounterId
  const canView = useCan('hospitalization.view_record')
  const canRequest = useCan('hospitalization.request')
  const { data, isPending, isError, error } = usePatientAdmissions(patientId, canView)
  if (!canView) return null
  // Une seule hospitalisation en cours par patient.
  const free = data && !data.some((a) => CURRENT.includes(a.status))
  return (
    <section aria-labelledby="hospitalizations-title" className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="hospitalizations-title" className="text-base font-semibold text-slate-800">Hospitalisation</h3>
        {canRequest && !deceased && free && (
          <Link to={requestPath(patientId, origin, fromConsultation ? `${location.pathname}${location.search}` : undefined)} className="ml-auto text-sm text-(--mod) underline">Demander une hospitalisation</Link>
        )}
      </div>
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucune hospitalisation.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {data.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <Link to={stayPath(a.id)} className="font-mono text-(--mod) underline">{a.admission_number}</Link>
              <span className="text-slate-800">{a.serviceName}</span>
              <span className="text-slate-600">
                {a.admitted_at
                  ? `du ${formatTimestampDate(a.admitted_at)}${a.discharged_at ? ` au ${formatTimestampDate(a.discharged_at)}` : ''}`
                  : `demandée le ${formatTimestampDate(a.requested_at)}`}
              </span>
              <span className="ml-auto"><StatusBadge status={a.status} /></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
