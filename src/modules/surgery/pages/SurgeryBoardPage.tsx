import { Link } from 'react-router'
import { useAuth, useCan } from '@/core/auth/useAuth'
import { formatDayTime, formatTimestampDate } from '@/core/format/dates'
import { ModulePage } from '@/core/ui/ModulePage'
import { StatusBadge, UrgencyBadge } from '../components/Parts'
import { formatDuration, formatTime } from '../components/surgeryDisplay'
import { useSurgeryBoard } from '../hooks/useSurgery'
import type { SurgerySummary } from '../types'

function PatientCell({ s }: { s: SurgerySummary }) {
  return (
    <Link to={`/bloc/${s.id}`} className="font-medium text-slate-900 underline">
      {s.patient ? `${s.patient.last_name} ${s.patient.first_name}` : s.surgery_number}
    </Link>
  )
}

/** Programme des salles groupé par jour (heure du Bénin). */
function Planning({ rows }: { rows: SurgerySummary[] }) {
  const days = new Map<string, SurgerySummary[]>()
  for (const s of rows) {
    const day = s.planned_start_at ? formatTimestampDate(s.planned_start_at) : ''
    days.set(day, [...(days.get(day) ?? []), s])
  }
  return (
    <div className="space-y-4">
      {[...days.entries()].map(([day, list]) => (
        <div key={day}>
          <h4 className="mb-1 text-sm font-semibold text-(--mod)">{day}</h4>
          <table className="w-full text-sm">
            <thead className="text-left text-slate-600">
              <tr><th className="w-28 py-1">Heure</th><th>Salle</th><th>Patient</th><th>Intervention</th><th>Chirurgien</th><th>État</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((s) => (
                <tr key={s.id}>
                  <td className="py-2">
                    {formatTime(s.planned_start_at)}
                    <span className="block text-xs text-slate-500">{formatDuration(s.planned_duration_minutes)}</span>
                  </td>
                  <td>{s.roomName ?? '—'}</td>
                  <td><PatientCell s={s} /></td>
                  <td>{s.procedureName} <UrgencyBadge urgency={s.urgency} /></td>
                  <td>{s.surgeonName ?? '—'}</td>
                  <td><StatusBadge status={s.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

/** Tableau du bloc : demandes à programmer, programme des salles, interventions récentes. */
export function SurgeryBoardPage() {
  const { user } = useAuth()
  const canRequest = useCan('surgery.request')
  const { data, isPending, isError, error } = useSurgeryBoard(user?.facilityId ?? '')
  return (
    <ModulePage color="surgery" title="Bloc opératoire" icon="scalpel">
      {canRequest && (
        <p className="mb-4 text-sm text-slate-700">
          Pour demander une intervention, ouvrez le dossier du patient (menu <Link to="/patients" className="underline">Patients</Link>)
          puis « Demander une intervention ».
        </p>
      )}
      {!user?.facilityId ? (
        <p className="text-slate-700">Votre compte n’est rattaché à aucun établissement : demandez à l’administrateur.</p>
      ) : isPending ? (
        <p className="text-slate-600">Chargement…</p>
      ) : isError ? (
        <p role="alert" className="text-red-800">{error.message}</p>
      ) : (
        <div className="space-y-6">
          <section aria-labelledby="bloc-demandes">
            <h3 id="bloc-demandes" className="mb-2 text-base font-semibold text-slate-800">
              Demandes à programmer ({data.requested.length})
            </h3>
            {data.requested.length === 0 ? (
              <p className="text-sm text-slate-600">Aucune demande en attente.</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-slate-600">
                  <tr><th className="py-1">Demandée le</th><th>Patient</th><th>Intervention</th><th>Indication</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.requested.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2">{formatDayTime(s.requested_at)}</td>
                      <td><PatientCell s={s} /></td>
                      <td>{s.procedureName} <UrgencyBadge urgency={s.urgency} /></td>
                      <td className="text-slate-700">{s.indication}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section aria-labelledby="bloc-programme">
            <h3 id="bloc-programme" className="mb-2 text-base font-semibold text-slate-800">Programme des salles</h3>
            {data.planned.length === 0
              ? <p className="text-sm text-slate-600">Aucune intervention programmée.</p>
              : <Planning rows={data.planned} />}
          </section>
          <section aria-labelledby="bloc-recentes">
            <h3 id="bloc-recentes" className="mb-2 text-base font-semibold text-slate-800">Closes ou annulées (30 derniers jours)</h3>
            {data.recent.length === 0 ? (
              <p className="text-sm text-slate-600">Aucune.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {data.recent.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-2 py-1.5">
                    <span className="font-mono text-slate-600">{s.surgery_number}</span>
                    <PatientCell s={s} />
                    <span className="text-slate-700">{s.procedureName}</span>
                    <span className="ml-auto"><StatusBadge status={s.status} /></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </ModulePage>
  )
}
