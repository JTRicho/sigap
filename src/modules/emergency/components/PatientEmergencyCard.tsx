import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { usePatientVisit } from '../hooks/useEmergency'
import { usePastVisits } from '../hooks/useRecord'
import { arrivalPath } from './emergencyDisplay'
import { LevelBadge } from './Parts'
import { OUTCOME_LABELS, recordPath, VISIT_STATUS_LABELS } from './recordDisplay'

/** Encadré « Urgences » de la fiche patient : passage en cours, ou enregistrement d'une arrivée. */
export function PatientEmergencyCard({ patientId }: { patientId: string }) {
  const canView = useCan('emergency.view')
  const canRegister = useCan('emergency.register')
  const canOpen = useCan('emergency.view_record')
  const { board, row } = usePatientVisit(patientId)
  const past = usePastVisits(patientId, canOpen)
  if (!canView) return null
  return (
    <section aria-labelledby="emergency-title" className="rounded-sm border border-slate-200 p-4">
      <h3 id="emergency-title" className="text-base font-semibold text-slate-800">Urgences</h3>
      <div className="mt-2 text-sm">
        {board.isError && <p role="alert" className="text-red-800">{board.error.message}</p>}
        {row ? (
          <p className="flex flex-wrap items-center gap-2 text-slate-800">
            <span>Aux urgences depuis {formatDayTime(row.arrived_at)}</span>
            <LevelBadge level={row.triage_level} name={row.triage_name} />
            {canOpen
              ? <Link to={recordPath(row.visit_id)} className="underline">Ouvrir le dossier des urgences</Link>
              : <Link to="/urgences" className="underline">Voir le tableau des urgences</Link>}
          </p>
        ) : board.isLoading ? <p className="text-slate-600">Chargement…</p> : !board.isError && (
          canRegister
            ? <Link to={arrivalPath(patientId)} className="inline-flex min-h-9 items-center rounded-sm bg-red-700 px-3 py-2 font-medium text-white hover:brightness-95">Enregistrer aux urgences</Link>
            : <p className="text-slate-600">Pas de passage en cours.</p>
        )}
        {past.isError && <p role="alert" className="mt-2 text-red-800">{past.error.message}</p>}
        {past.data && past.data.some((p) => p.id !== row?.visit_id) && (
          <ul className="mt-2 divide-y divide-slate-100" aria-label="Passages précédents">
            {past.data.filter((p) => p.id !== row?.visit_id).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-1.5">
                <Link to={recordPath(p.id)} className="font-mono text-(--mod) underline">{p.visit_number}</Link>
                <span className="text-slate-800">{formatDayTime(p.arrived_at)} : {p.reason}</span>
                <span className="ml-auto text-slate-600">{p.outcome ? OUTCOME_LABELS[p.outcome] : VISIT_STATUS_LABELS[p.status]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
