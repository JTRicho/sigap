import { Link } from 'react-router'
import { useCan } from '@/core/auth/useAuth'
import { formatDayTime } from '@/core/format/dates'
import { usePatientVisit } from '../hooks/useEmergency'
import { arrivalPath } from './emergencyDisplay'
import { LevelBadge } from './Parts'

/** Encadré « Urgences » de la fiche patient : passage en cours, ou enregistrement d'une arrivée. */
export function PatientEmergencyCard({ patientId }: { patientId: string }) {
  const canView = useCan('emergency.view')
  const canRegister = useCan('emergency.register')
  const { board, row } = usePatientVisit(patientId)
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
            <Link to="/urgences" className="underline">Voir le tableau des urgences</Link>
          </p>
        ) : board.isLoading ? <p className="text-slate-600">Chargement…</p> : !board.isError && (
          canRegister
            ? <Link to={arrivalPath(patientId)} className="inline-flex min-h-9 items-center rounded-sm bg-red-700 px-3 py-2 font-medium text-white hover:brightness-95">Enregistrer aux urgences</Link>
            : <p className="text-slate-600">Pas de passage en cours.</p>
        )}
      </div>
    </section>
  )
}
