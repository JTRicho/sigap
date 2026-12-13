import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { usePatientSurgeries } from '../hooks/useSurgery'
import { StatusBadge } from './Parts'

/** Encadré « Bloc opératoire » de la fiche patient : interventions et demande. */
export function PatientSurgeriesCard({ patientId, deceased }: { patientId: string; deceased: boolean }) {
  const canView = useCan('surgery.view')
  const canRequest = useCan('surgery.request')
  const { data, isPending, isError, error } = usePatientSurgeries(patientId, canView)
  if (!canView) return null
  return (
    <section aria-labelledby="surgeries-title" className="rounded-sm border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="surgeries-title" className="text-base font-semibold text-slate-800">Bloc opératoire</h3>
        {canRequest && !deceased && (
          <Link to={`/bloc/demande?patient=${patientId}`} className="ml-auto text-sm text-(--mod) underline">
            Demander une intervention
          </Link>
        )}
      </div>
      {isPending ? (
        <p className="mt-2 text-sm text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="mt-2 text-sm text-red-800">{error.message}</p>
      ) : data.length === 0 ? (
        <p className="mt-2 text-sm text-slate-600">Aucune intervention.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <Link to={`/bloc/${s.id}`} className="font-mono text-(--mod) underline">{s.surgery_number}</Link>
              <span className="text-slate-800">{s.procedureName}</span>
              <span className="text-slate-600">{formatDayTime(s.planned_start_at ?? s.requested_at)}</span>
              <span className="ml-auto"><StatusBadge status={s.status} /></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
